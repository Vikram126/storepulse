import type { PGlite } from '@electric-sql/pglite';
import { createTestApp } from '@databricks/appkit/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { addTestData, createTestDatabase } from '../db/test-database';
import { findMissingDatasets } from './agent-access';
import { guardedGenie } from './guarded-genie';

const ALL = ['inventory', 'sales', 'shifts', 'stores'];
const ROUTES = [
  ['a new question', 'post', '/messages'],
  ['an old chat', 'get', '/conversations/old-chat'],
  ['one old message', 'get', '/conversations/old-chat/messages/old-message'],
] as const;

let db: PGlite;
let app: Awaited<ReturnType<typeof startApp>>;
let readable: string[];
let log: { mockRestore: () => void };
const canReadTable = vi.fn((fullName: string) => Promise.resolve(readable.includes(fullName.split('.')[2])));
const genieCalled = vi.fn();

/** The real Genie plugin and routes, with a stand-in for Databricks. */
function startApp() {
  const oldChat = () => {
    genieCalled();
    return Promise.resolve({ messages: [{ message_id: 'old-message', content: 'OLD LABOR FIGURES' }] });
  };
  const refuse = () => {
    genieCalled();
    return Promise.reject(new Error('Not needed in this test'));
  };
  return createTestApp({
    plugins: [
      guardedGenie(
        { spaces: { 'store-performance': 'id-1', 'labor-and-staffing': 'id-2', 'not-in-portal': 'id-3' } },
        (_req, agentId) => findMissingDatasets(agentId, (sql, values) => db.query(sql, values), canReadTable)
      ),
    ],
    responses: {
      'genie.listConversationMessages': oldChat,
      'genie.startConversation': refuse,
      'genie.getMessage': refuse,
    },
    env: { DATABRICKS_GENIE_SPACE_ID: 'id-1' },
    nodeEnv: 'production',
  });
}

beforeAll(async () => {
  db = await createTestDatabase();
  await addTestData(db);
  await db.exec('SET ROLE portal_app');
  app = await startApp();
});
afterAll(async () => {
  await app.close();
  await db.close();
});
beforeEach(() => {
  readable = ALL;
  genieCalled.mockClear();
  log = vi.spyOn(console, 'error').mockImplementation(() => {});
});
// Not vi.restoreAllMocks(), which would also remove AppKit's stand-in for Databricks.
afterEach(() => log.mockRestore());

const call = (method: 'get' | 'post', agent: string, path: string, headers = {}) =>
  app[method](`/api/genie/${agent}${path}`, {
    obo: true,
    headers,
    ...(method === 'post' && { body: { content: 'Hello' } }),
  });

describe.each(ROUTES)('%s', (_name, method, path) => {
  test.each([
    ['labor-and-staffing', ['stores', 'sales', 'inventory'], 'shifts'],
    ['store-performance', ['stores', 'sales', 'shifts'], 'inventory'],
    ['store-performance', [], 'inventory, sales, stores'],
  ])('%s is blocked with only %j', async (agent, tables, missing) => {
    readable = tables;
    const response = await call(method, agent, path);
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ error: `You need access to these datasets first: ${missing}.` });
    expect(genieCalled).not.toHaveBeenCalled();
  });

  test('is allowed with every table the agent needs', async () => {
    readable = ['stores', 'sales', 'inventory'];
    const response = await call(method, 'store-performance', path);
    await response.text();
    expect(response.status).toBe(200);
    expect(genieCalled).toHaveBeenCalled();
  });

  test('is blocked if access cannot be checked', async () => {
    canReadTable.mockRejectedValueOnce(new Error('secret detail'));
    const response = await call(method, 'store-performance', path);
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('secret');
    expect(genieCalled).not.toHaveBeenCalled();
  });

  test('is blocked for an agent with no datasets listed in the portal', async () => {
    expect((await call(method, 'not-in-portal', path)).status).toBe(404);
    expect(genieCalled).not.toHaveBeenCalled();
  });

  test('is blocked however the address is written', async () => {
    readable = [];
    for (const agent of ['labor%2Dand%2Dstaffing', '/labor-and-staffing', 'LABOR-AND-STAFFING']) {
      await (await call(method, agent, path)).text();
    }
    expect(genieCalled).not.toHaveBeenCalled();
  });
});

test('an old chat stops opening as soon as access is revoked', async () => {
  const path = '/conversations/old-chat';
  expect(await (await call('get', 'labor-and-staffing', path)).text()).toContain('OLD LABOR FIGURES');
  readable = ['stores', 'sales', 'inventory'];
  const response = await call('get', 'labor-and-staffing', path);
  expect(response.status).toBe(403);
  expect(await response.text()).not.toContain('OLD LABOR FIGURES');
});

test('a recent answer cannot be replayed through an agent the person can still use', async () => {
  const path = '/conversations/old-chat?requestId=recent';
  const first = await (await call('get', 'labor-and-staffing', path)).text();
  const firstEvent = /^id: ?(\S+)/m.exec(first)?.[1] ?? '';
  expect(firstEvent).not.toBe('');

  // The same agent can resume it. Another agent must start a new call instead.
  genieCalled.mockClear();
  await (await call('get', 'labor-and-staffing', path, { 'last-event-id': firstEvent })).text();
  expect(genieCalled).not.toHaveBeenCalled();

  readable = ['stores', 'sales', 'inventory'];
  await (await call('get', 'store-performance', path, { 'last-event-id': firstEvent })).text();
  expect(genieCalled).toHaveBeenCalledTimes(1);
});

test('every Genie route has the agent in its address, so the check covers all of them', () => {
  const paths: string[] = [];
  const record = (path: string) => paths.push(path);
  const router = { param: vi.fn(), get: record, post: record, put: record, patch: record, delete: record, use: record };
  const { plugin: Plugin, config } = guardedGenie({ spaces: { a: 'b' } }, () => Promise.resolve([]));
  new Plugin(config).injectRoutes(router as never);
  expect(paths).toHaveLength(3);
  for (const path of paths) expect(path).toMatch(/^\/:alias\//);
});
