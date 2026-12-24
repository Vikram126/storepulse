import type { PGlite } from '@electric-sql/pglite';
import type { Request } from 'express';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { addTestData, createTestDatabase } from '../../db/test-database';
import type { Outcome } from '../table-grants';
import { code, startTestServer, type Caller } from './test-server';

const OK: Outcome = { ok: true };
const REFUSED: Outcome = { ok: false, code: 'NOT_ALLOWED', certain: true, reason: 'PERMISSION_DENIED' };
const UNCLEAR: Outcome = { ok: false, code: 'TIMED_OUT', certain: false };

const GRANT = 'GRANT SELECT ON TABLE `storepulse`.`storepulse`.`sales` TO `requester@example.com`';
const REVOKE = 'REVOKE SELECT ON TABLE `storepulse`.`storepulse`.`sales` FROM `requester@example.com`';

let db: PGlite;
let server: Awaited<ReturnType<typeof startTestServer>>;
let readable = false;
const canReadTable = vi.fn(() => Promise.resolve(readable));
const runAsUser = vi.fn((_req: Request, _statement: string): Promise<Outcome> => Promise.resolve(OK));

beforeAll(async () => {
  db = await createTestDatabase();
  await addTestData(db);
  await db.exec('SET ROLE portal_app');
  server = await startTestServer(db, { canReadTable, runAsUser });
});
afterAll(async () => {
  server.close();
  await db.close();
});

const asOwner = async (sql: string) => {
  await db.exec(`RESET ROLE; ${sql}; SET ROLE portal_app`);
};

beforeEach(() => {
  readable = false;
  canReadTable.mockReset().mockImplementation(() => Promise.resolve(readable));
  runAsUser.mockReset().mockResolvedValue(OK);
});
afterEach(() => asOwner('TRUNCATE portal.audit_log, portal.requests'));

/** Adds a request for the sales dataset, which "owner" owns. */
async function addRequest(changes = '', requesterId = '1') {
  await asOwner(
    `INSERT INTO portal.requests (requester_id, dataset_id, reason) VALUES ('${requesterId}', 'sales', 'Report')`
  );
  if (changes) await asOwner(`UPDATE portal.requests SET ${changes}`);
  const { rows } = await db.query<{ id: number }>('SELECT max(id) AS id FROM portal.requests');
  return String(rows[0].id);
}

const APPROVED = `decision = 'approved', decided_by = '2', decided_at = now()`;
const FAILED = `${APPROVED}, access_state = 'failed', access_error_code = 'NOT_ALLOWED'`;
const GRANTED = `${APPROVED}, access_state = 'granted', access_changed_at = now()`;

const FIELDS = 'id decision recordedAccessState accessErrorCode inProgress';
const act = (caller: Caller, action: string, id: string, headers = {}) =>
  server.ask(caller, `mutation ($id: ID!) { ${action}(id: $id) { ${FIELDS} } }`, { id }, headers);
const request = (caller: Caller, datasetId = 'sales', reason = 'Report') =>
  server.ask(
    caller,
    'mutation ($d: ID!, $r: String!) { requestAccess(datasetId: $d, reason: $r) { decision datasetId reason } }',
    { d: datasetId, r: reason }
  );

const saved = async () =>
  (
    await db.query<Record<string, unknown>>(
      'SELECT decision, decided_by, access_state, access_error_code, lock_id IS NOT NULL AS locked FROM portal.requests'
    )
  ).rows[0];
const audit = async () =>
  (
    await db.query<{ row: string }>(
      `SELECT concat_ws(' ', actor_id, action, result, details) AS row FROM portal.audit_log ORDER BY id`
    )
  ).rows.map(({ row }) => row);

describe('every mutation with every role', () => {
  const START = { approve: '', reject: '', retryGrant: FAILED, revoke: GRANTED };
  type Action = keyof typeof START;
  const allowed: Record<Action, Caller[]> = {
    approve: ['owner', 'admin'],
    reject: ['owner', 'admin'],
    retryGrant: ['owner', 'admin'],
    revoke: ['admin'],
  };
  const everyone: Caller[] = ['requester', 'otherRequester', 'owner', 'otherOwner', 'admin', 'noRole', 'unknown'];
  const cases = (Object.keys(START) as Action[]).flatMap((action) =>
    everyone.map((caller) => [action, caller] as const)
  );

  test.each(cases.filter(([action, caller]) => allowed[action].includes(caller)))(
    '%s: %s can',
    async (action, caller) => {
      const id = await addRequest(START[action]);
      const result = await act(caller, action, id);
      expect(result.errors).toBeUndefined();
      expect(result.data).toMatchObject({ [action]: { id, inProgress: false } });
    }
  );

  test.each(cases.filter(([action, caller]) => !allowed[action].includes(caller)))(
    '%s: %s cannot, and nothing changes',
    async (action, caller) => {
      const id = await addRequest(START[action]);
      const before = await saved();
      expect(code(await act(caller, action, id))).toBe('FORBIDDEN');
      expect(await saved()).toEqual(before);
      expect(await audit()).toEqual([]);
      expect(runAsUser).not.toHaveBeenCalled();
    }
  );

  test.each(everyone.filter((caller) => !['requester', 'otherRequester'].includes(caller)))(
    'requestAccess: %s cannot without the requester role',
    async (caller) => {
      expect(code(await request(caller))).toBe('FORBIDDEN');
      expect(await saved()).toBeUndefined();
    }
  );

  test.each(['requestAccess', ...Object.keys(START)])('%s: refused with no signed-in user', async (action) => {
    const id = await addRequest(START[action as Action] ?? '');
    const result = action === 'requestAccess' ? await request('signedOut') : await act('signedOut', action, id);
    expect(result.status).toBe(401);
  });

  test('a request that does not exist gives the same answer as one that is not yours', async () => {
    const id = await addRequest();
    const messages = await Promise.all(
      [id, '999999', '1 OR 1=1'].map(async (each) => (await act('otherOwner', 'approve', each)).errors?.[0].message)
    );
    expect(new Set(messages).size).toBe(1);
  });
});

describe('requestAccess', () => {
  test('saves the request and its audit row', async () => {
    const { data } = await request('requester', 'sales', '  Monthly report ');
    expect(data).toEqual({ requestAccess: { decision: 'pending', datasetId: 'sales', reason: 'Monthly report' } });
    expect(await audit()).toEqual(['1 request success']);
    expect(runAsUser).not.toHaveBeenCalled();
  });

  test('refuses a second open request, and allows one after a revoke', async () => {
    const id = await addRequest(GRANTED);
    expect(code(await request('requester'))).toBe('CONFLICT');
    await act('admin', 'revoke', id);
    expect((await request('requester')).errors).toBeUndefined();
  });

  test.each([
    ['no reason', 'sales', '   '],
    ['a very long reason', 'sales', 'x'.repeat(1001)],
    ['an unknown dataset', "sales'; DROP TABLE x", 'Report'],
  ])('refuses %s', async (_name, dataset, reason) => {
    expect(code(await request('requester', dataset, reason))).toBe('BAD_INPUT');
    expect(await audit()).toEqual([]);
  });
});

describe('nobody can decide their own request', () => {
  test.each(['approve', 'reject'])('%s is refused, even for the dataset owner and an admin', async (action) => {
    for (const [caller, id] of [
      ['owner', '2'],
      ['admin', '3'],
    ] as const) {
      const requestId = await addRequest('', id);
      const result = await act(caller, action, requestId);
      expect(result.errors?.[0].message).toBe('You cannot decide your own request.');
      expect(runAsUser).not.toHaveBeenCalled();
      await asOwner('TRUNCATE portal.audit_log, portal.requests');
    }
  });

  test('a grant that someone else approved can be retried by the person who asked, if they are an admin', async () => {
    const id = await addRequest(FAILED, '3');
    expect((await act('admin', 'retryGrant', id)).data).toMatchObject({
      retryGrant: { recordedAccessState: 'granted' },
    });
  });
});

describe('approve and grant', () => {
  test('saves the decision before granting, and grants as the approver', async () => {
    const id = await addRequest();
    runAsUser.mockImplementationOnce(async (req, statement) => {
      // This runs while Databricks is working. The decision must already be saved, but not as access.
      expect(await saved()).toMatchObject({ decision: 'approved', access_state: 'not_started', locked: true });
      expect(await audit()).toEqual(['2 approve success']);
      expect(req.header('x-forwarded-access-token')).toBe('token-of-2');
      expect(statement).toBe(GRANT);
      return OK;
    });

    expect((await act('owner', 'approve', id)).data).toMatchObject({
      approve: { decision: 'approved', recordedAccessState: 'granted', accessErrorCode: null },
    });
    expect(await saved()).toMatchObject({ decided_by: '2', access_state: 'granted', locked: false });
    expect(await audit()).toEqual(['2 approve success', '2 grant success']);
  });

  test('reject changes no access', async () => {
    const id = await addRequest();
    await act('owner', 'reject', id);
    expect(await saved()).toMatchObject({ decision: 'rejected', access_state: 'not_started', locked: false });
    expect(await audit()).toEqual(['2 reject success']);
    expect(runAsUser).not.toHaveBeenCalled();
  });

  test('a failed grant is shown as failed, and can be retried by someone with the rights', async () => {
    const id = await addRequest();
    runAsUser.mockResolvedValueOnce(REFUSED);
    expect((await act('owner', 'approve', id)).data).toMatchObject({
      approve: { decision: 'approved', recordedAccessState: 'failed', accessErrorCode: 'NOT_ALLOWED' },
    });

    expect((await act('admin', 'retryGrant', id)).data).toMatchObject({
      retryGrant: { recordedAccessState: 'granted', accessErrorCode: null },
    });
    expect(runAsUser).toHaveBeenLastCalledWith(expect.anything(), GRANT);
    expect(await audit()).toEqual([
      '2 approve success',
      '2 grant failed NOT_ALLOWED: PERMISSION_DENIED',
      '3 grant started',
      '3 grant success',
    ]);
  });

  test('without a user token it refuses, instead of granting as the app', async () => {
    const id = await addRequest();
    expect(code(await act('owner', 'approve', id, { 'x-forwarded-access-token': ' ' }))).toBe('FORBIDDEN');
    expect(await saved()).toMatchObject({ decision: 'pending' });
    expect(runAsUser).not.toHaveBeenCalled();
  });

  test.each([
    ['table', `UPDATE portal.datasets SET full_name = 'a.b.c TO x; --' WHERE id = 'sales'`],
    ['person', `UPDATE portal.users SET email = 'account users' WHERE id = '1'`],
  ])('an unsafe %s name in the database stops everything', async (_name, change) => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const id = await addRequest();
    await asOwner(change);
    expect(code(await act('owner', 'approve', id))).toBe('INTERNAL');
    expect(await saved()).toMatchObject({ decision: 'pending' });
    expect(await audit()).toEqual([]);
    expect(runAsUser).not.toHaveBeenCalled();
    await asOwner(`UPDATE portal.datasets SET full_name = 'storepulse.storepulse.sales' WHERE id = 'sales';
      UPDATE portal.users SET email = 'requester@example.com' WHERE id = '1'`);
    log.mockRestore();
  });

  test('if the audit row cannot be saved, neither is the decision, and nothing is granted', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const id = await addRequest();
    await asOwner('REVOKE INSERT (action) ON portal.audit_log FROM portal_app');
    expect(code(await act('owner', 'approve', id))).toBe('INTERNAL');
    expect(await saved()).toMatchObject({ decision: 'pending' });
    expect(runAsUser).not.toHaveBeenCalled();
    await asOwner('GRANT INSERT (action) ON portal.audit_log TO portal_app');
    log.mockRestore();
  });
});

describe('revoke', () => {
  test('a completed revoke is recorded', async () => {
    const id = await addRequest(GRANTED);
    expect((await act('admin', 'revoke', id)).data).toMatchObject({ revoke: { recordedAccessState: 'revoked' } });
    expect(runAsUser).toHaveBeenCalledWith(expect.anything(), REVOKE);
    expect(await audit()).toEqual(['3 revoke started', '3 revoke success']);
  });

  test('a failed revoke still shows as granted, and can be tried again', async () => {
    const id = await addRequest(GRANTED);
    runAsUser.mockResolvedValueOnce(REFUSED);
    expect((await act('admin', 'revoke', id)).data).toMatchObject({
      revoke: { recordedAccessState: 'granted', accessErrorCode: 'NOT_ALLOWED' },
    });
    expect((await act('admin', 'revoke', id)).data).toMatchObject({
      revoke: { recordedAccessState: 'revoked', accessErrorCode: null },
    });
  });

  test.each([
    ['failed', FAILED],
    ['never ran', APPROVED],
  ])('an approved request whose grant %s can be closed', async (_name, state) => {
    const id = await addRequest(state);
    expect((await act('admin', 'revoke', id)).data).toMatchObject({ revoke: { recordedAccessState: 'revoked' } });
  });

  test('a failed revoke of a grant that never ran is shown as failed', async () => {
    const id = await addRequest(APPROVED);
    runAsUser.mockResolvedValueOnce(REFUSED);
    expect((await act('admin', 'revoke', id)).data).toMatchObject({ revoke: { recordedAccessState: 'failed' } });
  });
});

describe('two actions at once', () => {
  /** Starts both at the same time. Exactly one must win, and Databricks must be called at most once. */
  async function race(first: () => ReturnType<typeof act>, second: () => ReturnType<typeof act>) {
    runAsUser.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve(OK), 50)));
    const results = await Promise.all([first(), second()]);
    expect(results.map(code).sort()).toEqual(['CONFLICT', undefined]);
    return results.findIndex((result) => !result.errors);
  }

  test('two approvals', async () => {
    const id = await addRequest();
    await race(
      () => act('owner', 'approve', id),
      () => act('admin', 'approve', id)
    );
    expect(runAsUser).toHaveBeenCalledTimes(1);
    expect(await audit()).toHaveLength(2);
  });

  test('an approval and a rejection', async () => {
    const id = await addRequest();
    const winner = await race(
      () => act('owner', 'approve', id),
      () => act('admin', 'reject', id)
    );
    expect(await saved()).toMatchObject({ decision: winner === 0 ? 'approved' : 'rejected' });
    expect(runAsUser).toHaveBeenCalledTimes(winner === 0 ? 1 : 0);
  });

  test('a retry and a revoke', async () => {
    const id = await addRequest(FAILED);
    const winner = await race(
      () => act('owner', 'retryGrant', id),
      () => act('admin', 'revoke', id)
    );
    expect(await saved()).toMatchObject({ access_state: winner === 0 ? 'granted' : 'revoked' });
    expect(runAsUser).toHaveBeenCalledTimes(1);
  });

  test('a revoke is refused while an approval is still granting', async () => {
    const id = await addRequest();
    let finish = (_outcome: Outcome) => {};
    runAsUser.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    const approval = act('owner', 'approve', id);
    await vi.waitFor(() => expect(runAsUser).toHaveBeenCalled());

    expect(code(await act('admin', 'revoke', id))).toBe('CONFLICT');
    finish(OK);
    expect((await approval).data).toMatchObject({ approve: { recordedAccessState: 'granted' } });
  });

  test('two requests for the same dataset', async () => {
    const results = await Promise.all([request('requester'), request('requester')]);
    expect(results.map(code).sort()).toEqual(['CONFLICT', undefined]);
  });
});

describe('when something stops halfway', () => {
  const locked = (minutes: number) =>
    `${APPROVED}, lock_id = gen_random_uuid(), locked_until = now() + interval '${minutes} minutes'`;

  test('after the app stops during a grant, retry waits for the lock and then works', async () => {
    const id = await addRequest(locked(1));
    expect(code(await act('owner', 'retryGrant', id))).toBe('CONFLICT');
    await asOwner(`UPDATE portal.requests SET locked_until = now() - interval '1 second'`);
    expect((await act('owner', 'retryGrant', id)).data).toMatchObject({
      retryGrant: { recordedAccessState: 'granted' },
    });
  });

  test('the lock lasts 5 minutes by the database clock, even if the clock of the app is wrong', async () => {
    const id = await addRequest();
    vi.spyOn(Date, 'now').mockReturnValue(0);
    let minutes = 0;
    runAsUser.mockImplementationOnce(async () => {
      const { rows } = await db.query<{ minutes: number }>(
        'SELECT (extract(epoch FROM locked_until - clock_timestamp()) / 60)::float8 AS minutes FROM portal.requests'
      );
      minutes = rows[0].minutes;
      return OK;
    });
    await act('owner', 'approve', id);
    vi.mocked(Date.now).mockRestore();
    expect(minutes).toBeGreaterThan(4.9);
    expect(minutes).toBeLessThanOrEqual(5);
  });

  test('an unclear result is shown as failed and stays locked, so a late grant cannot overlap a revoke', async () => {
    const id = await addRequest();
    runAsUser.mockResolvedValueOnce(UNCLEAR);
    expect((await act('owner', 'approve', id)).data).toMatchObject({
      approve: { recordedAccessState: 'failed', accessErrorCode: 'TIMED_OUT', inProgress: true },
    });
    expect(code(await act('admin', 'revoke', id))).toBe('CONFLICT');
  });

  test('an unexpected error while granting is saved as an unclear result', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const id = await addRequest();
    runAsUser.mockRejectedValueOnce(new Error('token-of-2 leaked'));
    expect((await act('owner', 'approve', id)).data).toMatchObject({
      approve: { recordedAccessState: 'failed', accessErrorCode: 'NOT_CONFIRMED', inProgress: true },
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('token-of-2');
    log.mockRestore();
  });

  test('a result that arrives after someone else took over does not overwrite theirs', async () => {
    const id = await addRequest();
    runAsUser.mockImplementationOnce(async () => {
      await asOwner(`UPDATE portal.requests SET lock_id = gen_random_uuid()`);
      return OK;
    });
    expect(code(await act('owner', 'approve', id))).toBe('CONFLICT');
    expect(await saved()).toMatchObject({ access_state: 'not_started', locked: true });
    expect(await audit()).toContain('2 grant success'); // It did happen, so it is still recorded.
  });
});

describe('what the person who asked is told', () => {
  const liveAccess = async (caller: Caller = 'requester') => {
    const { data } = await server.ask(caller, '{ requests { items { liveAccess allowedActions } } }');
    return (data?.requests as unknown as { items: { liveAccess: string | null }[] }).items[0]?.liveAccess;
  };

  test('working only when Unity Catalog confirms it', async () => {
    await addRequest(GRANTED);
    readable = true;
    expect(await liveAccess()).toBe('working');
  });

  test('settling at first, then not working after 5 minutes', async () => {
    await addRequest(GRANTED);
    expect(await liveAccess()).toBe('settling');
    await asOwner(`UPDATE portal.requests SET access_changed_at = now() - interval '6 minutes'`);
    expect(await liveAccess()).toBe('not_working');
  });

  test('unknown if the check fails, never working', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await addRequest(GRANTED);
    canReadTable.mockRejectedValueOnce(new Error('Databricks is down'));
    expect(await liveAccess()).toBe('unknown');
    log.mockRestore();
  });

  test('nothing for a failed grant, or for someone else', async () => {
    await addRequest(FAILED);
    expect(await liveAccess()).toBeNull();
    await asOwner(`UPDATE portal.requests SET access_state = 'granted'`);
    expect(await liveAccess('admin')).toBeNull();
    expect(canReadTable).not.toHaveBeenCalled();
  });
});

describe('allowedActions matches what the server accepts', () => {
  test.each<[string, string, Caller, string[]]>([
    ['pending', '', 'owner', ['approve', 'reject']],
    ['pending', '', 'requester', []],
    ['failed', FAILED, 'owner', ['retryGrant']],
    ['failed', FAILED, 'admin', ['retryGrant', 'revoke']],
    ['granted', GRANTED, 'owner', []],
    ['granted', GRANTED, 'admin', ['revoke']],
  ])('%s %s: %s', async (_name, state, caller, expected) => {
    await addRequest(state);
    const { data } = await server.ask(caller, '{ requests { items { allowedActions } } }');
    expect(data).toEqual({ requests: { items: [{ allowedActions: expected }] } });
  });
});

describe('limits on changes', () => {
  test('only one change per call, also through a fragment', async () => {
    const id = await addRequest();
    const two = `mutation { a: approve(id: ${id}) { id } b: reject(id: ${id}) { id } }`;
    const hidden = `mutation { ...x } fragment x on Mutation { a: approve(id: ${id}) { id } b: reject(id: ${id}) { id } }`;
    for (const query of [two, hidden]) {
      expect((await server.ask('owner', query)).errors?.[0].message).toContain('one change at a time');
    }
    expect(await saved()).toMatchObject({ decision: 'pending' });
  });

  test('a form on another website cannot send a change', async () => {
    const id = await addRequest();
    const result = await act('owner', 'approve', id, { 'content-type': 'text/plain; x=application/json' });
    expect(result.status).toBe(415);
    expect(await saved()).toMatchObject({ decision: 'pending' });
  });
});
