import type { PGlite } from '@electric-sql/pglite';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { addTestData, createTestDatabase } from './test-database';

let db: PGlite;

beforeAll(async () => {
  db = await createTestDatabase();
  await addTestData(db);
});
afterAll(() => db.close());

// Undo each test's changes.
beforeEach(() => db.exec('BEGIN'));
afterEach(() => db.exec('ROLLBACK'));

const PENDING = `INSERT INTO portal.requests (requester_id, dataset_id, reason) VALUES ('1', 'sales', 'Report')`;
const setLatest = (changes: string) =>
  db.exec(`UPDATE portal.requests SET ${changes} WHERE id = (SELECT max(id) FROM portal.requests)`);
const approve = () => setLatest(`decision = 'approved', decided_by = '2', decided_at = now()`);
const reject = () => setLatest(`decision = 'rejected', decided_by = '2', decided_at = now()`);

describe('one open request per person and dataset', () => {
  test('a second request is refused while the first is pending', async () => {
    await db.exec(PENDING);
    await expect(db.exec(PENDING)).rejects.toThrow('one_open_request');
  });

  test.each([
    ['not started', `access_state = 'not_started'`],
    ['failed', `access_state = 'failed', access_error_code = 'GRANT_FAILED'`],
    ['granted', `access_state = 'granted'`],
    ['still granted after a failed revoke', `access_state = 'granted', access_error_code = 'REVOKE_FAILED'`],
  ])('a second request is refused while the first is approved and %s', async (_name, state) => {
    await db.exec(PENDING);
    await approve();
    await setLatest(state);
    await expect(db.exec(PENDING)).rejects.toThrow('one_open_request');
  });

  test('a person can ask again after a rejection', async () => {
    await db.exec(PENDING);
    await reject();
    await db.exec(PENDING);
  });

  test('a person can ask again after a completed revoke', async () => {
    await db.exec(PENDING);
    await approve();
    await setLatest(`access_state = 'granted'`);
    await setLatest(`access_state = 'revoked'`);
    await db.exec(PENDING);
  });

  test('other people and other datasets are not affected', async () => {
    await db.exec(PENDING);
    await db.exec(PENDING.replace(`'1'`, `'5'`));
    await db.exec(PENDING.replace(`'sales'`, `'shifts'`));
  });
});

describe('decision and access are separate', () => {
  test('approving a request does not mark access as granted', async () => {
    await db.exec(PENDING);
    await approve();
    const { rows } = await db.query('SELECT decision, access_state FROM portal.requests');
    expect(rows).toEqual([{ decision: 'approved', access_state: 'not_started' }]);
  });

  test('a grant can be retried from "not started" and from "failed"', async () => {
    await db.exec(PENDING);
    await approve();
    await setLatest(`access_state = 'failed', access_error_code = 'GRANT_FAILED'`);
    await setLatest(`access_state = 'granted', access_error_code = NULL`);
  });

  test.each(['pending', 'rejected'])('access cannot be granted while the decision is %s', async (decision) => {
    await db.exec(PENDING);
    if (decision === 'rejected') await reject();
    await expect(setLatest(`access_state = 'granted'`)).rejects.toThrow('access_needs_approval');
  });

  test('a failed grant must record an error', async () => {
    await db.exec(PENDING);
    await approve();
    await expect(setLatest(`access_state = 'failed'`)).rejects.toThrow('error_matches_state');
  });

  test('nobody can decide their own request', async () => {
    await db.exec(PENDING);
    await expect(setLatest(`decision = 'approved', decided_by = '1', decided_at = now()`)).rejects.toThrow(
      'no_self_decision'
    );
  });

  test('a decision must say who made it', async () => {
    await db.exec(PENDING);
    await expect(setLatest(`decision = 'approved'`)).rejects.toThrow('decision_has_a_decider');
  });
});

describe('audit log', () => {
  const AUDIT = `INSERT INTO portal.audit_log (actor_id, actor_email, action, result, dataset_id)
    VALUES ('1', 'requester@example.com', 'request', 'success', 'sales')`;

  test('the app can add and read rows', async () => {
    await db.exec('SET LOCAL ROLE portal_app');
    await db.exec(AUDIT);
    expect((await db.query('SELECT id FROM portal.audit_log')).rows).toHaveLength(1);
  });

  test.each([
    ['edit', `UPDATE portal.audit_log SET result = 'failed'`],
    ['delete', 'DELETE FROM portal.audit_log'],
    ['empty', 'TRUNCATE portal.audit_log'],
    ['drop', 'DROP TABLE portal.audit_log'],
    [
      'backdate',
      AUDIT.replace('dataset_id)', 'dataset_id, occurred_at)').replace(`'sales')`, `'sales', '2020-01-01')`),
    ],
  ])('the app cannot %s it', async (_name, sql) => {
    await db.exec(AUDIT);
    await db.exec('SET LOCAL ROLE portal_app');
    await expect(db.exec(sql)).rejects.toThrow(/permission denied|must be owner/);
  });

  // PostgreSQL only warns here, so check that nothing changed.
  test('the app cannot give itself permission to edit it', async () => {
    await db.exec('SET LOCAL ROLE portal_app');
    await db.exec('GRANT UPDATE ON portal.audit_log TO portal_app');
    await expect(db.exec(`UPDATE portal.audit_log SET result = 'failed'`)).rejects.toThrow('permission denied');
  });

  test('a change and its audit row are saved together or not at all', async () => {
    await db.exec('SAVEPOINT change');
    await db.exec(PENDING);
    await expect(db.exec(AUDIT.replace(`'success'`, `'not a result'`))).rejects.toThrow('audit_log_result_check');
    await db.exec('ROLLBACK TO SAVEPOINT change');
    expect((await db.query('SELECT id FROM portal.requests')).rows).toEqual([]);
  });
});

describe('what the app can change in requests', () => {
  beforeEach(() => db.exec(PENDING));
  const asApp = (sql: string) => db.exec(`SET LOCAL ROLE portal_app; ${sql}`);

  test('it can add a request, decide it, lock it and record the result', async () => {
    await asApp(PENDING.replace(`'1'`, `'5'`));
    await approve();
    await setLatest(`lock_id = gen_random_uuid(), locked_until = now()`);
    await setLatest(`access_state = 'granted', access_changed_at = now(), lock_id = NULL, locked_until = NULL`);
  });

  test.each(['id = DEFAULT', `requester_id = '5'`, `dataset_id = 'shifts'`, `reason = 'x'`, 'created_at = now()'])(
    'it cannot set %s',
    async (change) => {
      await expect(asApp(`UPDATE portal.requests SET ${change}`)).rejects.toThrow('permission denied');
    }
  );

  test('it cannot add a request that is already approved', async () => {
    const approved = `INSERT INTO portal.requests (requester_id, dataset_id, reason, decision, decided_by, decided_at)
      VALUES ('5', 'sales', 'Report', 'approved', '2', now())`;
    await expect(asApp(approved)).rejects.toThrow('permission denied');
  });

  test.each([
    'DELETE FROM portal.requests',
    `INSERT INTO portal.user_roles VALUES ('1', 'admin')`,
    `UPDATE portal.datasets SET owner_id = '1'`,
    `UPDATE portal.datasets SET full_name = 'a.b.c'`,
    `UPDATE portal.users SET email = 'x@example.com'`,
    'DELETE FROM portal.agent_datasets',
  ])('it cannot run: %s', async (sql) => {
    await expect(asApp(sql)).rejects.toThrow('permission denied');
  });

  test('a request can only be locked after it is approved', async () => {
    await expect(setLatest(`lock_id = gen_random_uuid(), locked_until = now()`)).rejects.toThrow('lock_needs_approval');
  });
});
