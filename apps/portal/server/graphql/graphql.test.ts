import type { PGlite } from '@electric-sql/pglite';
import express from 'express';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { addTestData, createTestDatabase } from '../../db/test-database';
import { addGraphqlRoute } from './route';

const CALLERS = {
  requester: { id: '1', email: 'requester@example.com' },
  owner: { id: '2', email: 'owner@example.com' },
  admin: { id: '3', email: 'admin@example.com' },
  noRole: { id: '4', email: 'no-role@example.com' },
  unknown: { id: '99', email: 'unknown@example.com' }, // Signed in, but not in the portal's database.
};
type Caller = keyof typeof CALLERS | 'signedOut';

interface Result {
  // Tests check the exact shape, so a loose type is enough here.
  data?: Record<string, never> | null;
  errors?: { message: string; extensions?: { code?: string } }[];
}

let db: PGlite;
let server: Server;
let url: string;
let readableTables: string[];
const canReadTable = vi.fn((_req: unknown, fullName: string) =>
  Promise.resolve(readableTables.includes(fullName.split('.')[2]))
);

beforeAll(async () => {
  db = await createTestDatabase();
  await addTestData(db);
  await db.exec(`
    INSERT INTO portal.requests (requester_id, dataset_id, reason) VALUES
      ('1', 'sales', 'mine'), ('5', 'inventory', 'same owner'), ('5', 'shifts', 'other owner'), ('2', 'shifts', 'by owner');
    UPDATE portal.requests SET decision = 'approved', decided_by = '6', decided_at = now(),
      access_state = 'failed', access_error_code = 'GRANT_FAILED' WHERE reason = 'other owner';
    INSERT INTO portal.audit_log (actor_id, actor_email, action, result, request_id, dataset_id) VALUES
      ('1', 'requester@example.com', 'request', 'success', 1, 'sales'),
      ('5', 'other-requester@example.com', 'request', 'success', 2, 'inventory');
    SET ROLE portal_app; -- From here on, use the same permissions as the live app.
  `);

  const app = express();
  app.use(express.json());
  addGraphqlRoute(app, { query: (sql, values) => db.query(sql, values), canReadTable });
  server = await new Promise((resolve) => {
    const listening = app.listen(0, () => resolve(listening));
  });
  url = `http://localhost:${(server.address() as AddressInfo).port}/api/graphql`;
});

afterAll(async () => {
  server.close();
  await db.close();
});

beforeEach(() => {
  readableTables = [];
  canReadTable.mockClear();
});

async function ask(caller: Caller, query: string, variables = {}) {
  const user = caller === 'signedOut' ? undefined : CALLERS[caller];
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(user && { 'x-forwarded-user': `${user.id}@123`, 'x-forwarded-email': user.email }),
    },
    // A caller who lies in the body must gain nothing.
    body: JSON.stringify({ query, variables, user: CALLERS.admin, email: CALLERS.admin.email }),
  });
  return { status: response.status, ...((await response.json()) as Result) };
}

const code = (result: Result) => result.errors?.[0].extensions?.code;

const QUERIES = {
  me: '{ me { id email roles } }',
  datasets: '{ datasets { items { id ownerEmail hasAccess } } }',
  agents: '{ agents { items { id canUse missingDatasets { id } } } }',
  requests: '{ requests { items { reason } } }',
  auditLog: '{ auditLog { items { actorEmail action result } } }',
};

describe('every query with every role', () => {
  const mine = [{ reason: 'mine' }];
  const ownersView = [{ reason: 'by owner' }, { reason: 'same owner' }, { reason: 'mine' }];
  const everything = [{ reason: 'by owner' }, { reason: 'other owner' }, { reason: 'same owner' }, { reason: 'mine' }];

  test.each<[Caller, { id: string; email: string; roles: string[] }]>([
    ['requester', { ...CALLERS.requester, roles: ['requester'] }],
    ['owner', { ...CALLERS.owner, roles: ['data_owner'] }],
    ['admin', { ...CALLERS.admin, roles: ['admin'] }],
    ['noRole', { ...CALLERS.noRole, roles: [] }],
    ['unknown', { ...CALLERS.unknown, roles: [] }],
  ])('me: %s sees their own account', async (caller, me) => {
    expect((await ask(caller, QUERIES.me)).data).toEqual({ me });
  });

  test.each<Caller>(['requester', 'owner', 'admin'])('datasets: %s sees all four', async (caller) => {
    const { data } = await ask(caller, '{ datasets { items { id } } }');
    expect(data).toEqual({
      datasets: { items: [{ id: 'inventory' }, { id: 'sales' }, { id: 'shifts' }, { id: 'stores' }] },
    });
  });

  test.each<Caller>(['requester', 'owner', 'admin'])('agents: %s sees both', async (caller) => {
    const { data } = await ask(caller, '{ agents { items { id } } }');
    expect(data).toEqual({ agents: { items: [{ id: 'labor-and-staffing' }, { id: 'store-performance' }] } });
  });

  test.each<[Caller, string, { reason: string }[]]>([
    ['requester', 'only their own', mine],
    ['owner', 'their own and those for their datasets', ownersView],
    ['admin', 'all of them', everything],
  ])('requests: %s sees %s', async (caller, _description, items) => {
    expect((await ask(caller, QUERIES.requests)).data).toEqual({ requests: { items } });
  });

  test('auditLog: admin sees every row, newest first', async () => {
    expect((await ask('admin', QUERIES.auditLog)).data).toEqual({
      auditLog: {
        items: [
          { actorEmail: 'other-requester@example.com', action: 'request', result: 'success' },
          { actorEmail: 'requester@example.com', action: 'request', result: 'success' },
        ],
      },
    });
  });

  test.each<[keyof typeof QUERIES, Caller]>([
    ['auditLog', 'requester'],
    ['auditLog', 'owner'],
    ...(['datasets', 'agents', 'requests', 'auditLog'] as const).flatMap((query): [typeof query, Caller][] => [
      [query, 'noRole'],
      [query, 'unknown'],
    ]),
  ])('%s: refused for %s', async (query, caller) => {
    const result = await ask(caller, QUERIES[query]);
    expect(code(result)).toBe('FORBIDDEN');
    expect(result.data).toBeNull();
    expect(canReadTable).not.toHaveBeenCalled();
  });

  test.each(Object.keys(QUERIES) as (keyof typeof QUERIES)[])('%s: refused with no signed-in user', async (query) => {
    const result = await ask('signedOut', QUERIES[query]);
    expect(result.status).toBe(401);
    expect(code(result)).toBe('UNAUTHENTICATED');
    expect(result.data).toBeUndefined();
  });
});

describe('live access', () => {
  const ALL = ['inventory', 'sales', 'shifts', 'stores'];

  test.each([
    ['no tables', [], ['sales', 'shifts', 'stores'], ['inventory', 'sales', 'stores']],
    ['stores and sales', ['stores', 'sales'], ['shifts'], ['inventory']],
    ['stores, sales and inventory', ['stores', 'sales', 'inventory'], ['shifts'], []],
    ['all four tables', ALL, [], []],
  ])('agents: with %s, names what is missing', async (_name, tables, missingForLabor, missingForStores) => {
    readableTables = tables;
    const toIds = (ids: string[]) => ids.map((id) => ({ id }));
    expect((await ask('requester', QUERIES.agents)).data).toEqual({
      agents: {
        items: [
          {
            id: 'labor-and-staffing',
            canUse: missingForLabor.length === 0,
            missingDatasets: toIds(missingForLabor),
          },
          {
            id: 'store-performance',
            canUse: missingForStores.length === 0,
            missingDatasets: toIds(missingForStores),
          },
        ],
      },
    });
    // Each table is looked up once, although the two agents share some.
    expect(canReadTable).toHaveBeenCalledTimes(4);
  });

  test('being the owner or an admin in the portal does not count as access', async () => {
    const { data } = await ask('owner', '{ datasets(first: 1) { items { id hasAccess } } }');
    expect(data).toEqual({ datasets: { items: [{ id: 'inventory', hasAccess: false }] } });
  });

  test('an approved request whose grant failed is not shown as access', async () => {
    const { data } = await ask(
      'admin',
      '{ requests(first: 2) { items { reason decision recordedAccessState accessErrorCode decidedByEmail } } }'
    );
    expect(data).toMatchObject({
      requests: {
        items: [
          { decision: 'pending', recordedAccessState: 'not_started', accessErrorCode: null, decidedByEmail: null },
          {
            decision: 'approved',
            recordedAccessState: 'failed',
            accessErrorCode: 'GRANT_FAILED',
            decidedByEmail: 'other-owner@example.com',
          },
        ],
      },
    });
  });

  test('a failed access check is an error, not an answer', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    canReadTable.mockRejectedValueOnce(new Error('Databricks is down'));
    const result = await ask('requester', QUERIES.agents);
    expect(result.data).toBeNull();
    expect(code(result)).toBe('INTERNAL');
    log.mockRestore();
  });
});

describe('limits and errors', () => {
  test('pages follow on from each other without gaps or repeats', async () => {
    const seen: string[] = [];
    let after: string | null = null;
    do {
      const { data } = await ask(
        'admin',
        'query ($after: ID) { requests(first: 3, after: $after) { nextCursor items { reason } } }',
        { after }
      );
      const page = data?.requests as unknown as { nextCursor: string | null; items: { reason: string }[] };
      seen.push(...page.items.map((item) => item.reason));
      after = page.nextCursor;
    } while (after);
    expect(seen).toEqual(['by owner', 'other owner', 'same owner', 'mine']);
  });

  test.each(['datasets', 'agents', 'requests', 'auditLog'])('%s: refuses a page over 50 or under 1', async (query) => {
    for (const first of [51, 0, -1]) {
      expect(code(await ask('admin', `{ ${query}(first: ${first}) { nextCursor } }`))).toBe('BAD_INPUT');
    }
  });

  test('a cursor cannot carry SQL', async () => {
    expect(code(await ask('admin', '{ requests(after: "1 OR 1=1") { nextCursor } }'))).toBe('BAD_INPUT');
    const { data } = await ask('admin', `{ datasets(after: "x' OR '1'='1") { items { id } } }`);
    expect(data).toEqual({ datasets: { items: [] } });
  });

  test('a query nested too deeply is refused, also through fragments', async () => {
    const deep = '{ __schema { types { fields { type { ofType { name } } } } } }';
    const hidden = `{ __schema { ...a } } fragment a on __Schema { types { ...b } }
      fragment b on __Type { fields { type { ofType { name } } } }`;
    for (const query of [deep, hidden]) {
      expect((await ask('admin', query)).errors?.[0].message).toContain('5 levels');
    }
  });

  test('a fragment that includes itself is refused', async () => {
    const result = await ask('admin', '{ me { ...a } } fragment a on Me { id ...a }');
    expect(result.errors?.[0].message).toContain('Cannot spread fragment');
  });

  test('a very long query is refused', async () => {
    const aliases = Array.from({ length: 200 }, (_, index) => `a${index}: me { id }`).join(' ');
    expect((await ask('admin', `{ ${aliases} }`)).errors?.[0].message).toContain('500 tokens');
  });

  test('changes are not possible yet', async () => {
    expect((await ask('admin', 'mutation { approve }')).errors).toBeDefined();
  });

  test('an unexpected error shows only a reference number, which is also in the server log', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    canReadTable.mockRejectedValueOnce(new Error('secret table path'));
    const result = await ask('admin', '{ datasets(first: 1) { items { hasAccess } } }');

    const message = result.errors?.[0].message ?? '';
    expect(JSON.stringify(result)).not.toContain('secret');
    const reference = message.replace('Something went wrong. Reference: ', '');
    expect(reference).toMatch(/^[0-9a-f-]{36}$/);
    expect(log.mock.calls.flat().join()).toContain(reference);
    log.mockRestore();
  });
});
