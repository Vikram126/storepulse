import { createApp, server, type WorkspaceClient } from '@databricks/appkit';
import type { Request } from 'express';
import path from 'node:path';
import { addTestData, createTestDatabase } from '../db/test-database';
import { findMissingDatasets } from '../server/agent-access';
import { addGraphqlRoute } from '../server/graphql/route';
import { guardedGenie } from '../server/guarded-genie';
import { getSignedInUser } from '../server/signed-in-user';
import { startFakeGenie } from './fake-genie';
import { PORT } from './people';

/**
 * The built portal, run locally with nothing from Databricks. It proves nothing about live permissions.
 *
 * Real: the pages, AppKit's web server, the GraphQL API, and the database rules (in a PostgreSQL in memory).
 * Stand-ins: Unity Catalog, which is the list of tables below; Genie, which is fake-genie.ts; and
 * sign-in, which is the headers that Databricks would add. Tests send those headers themselves.
 */
startFakeGenie();
const db = await createTestDatabase();
await addTestData(db);
await addRequests();
// From here on, the same database rights as the deployed app.
await db.exec('SET ROLE portal_app');

const query = (sql: string, values?: unknown[]) => db.query<Record<string, unknown>>(sql, values);

// Who can read which tables, by email.
const TABLE = 'storepulse.storepulse.';
const access = new Map([
  ['requester@example.com', new Set(['stores', 'sales'].map((name) => TABLE + name))],
  ['admin@example.com', new Set(['stores', 'sales', 'inventory', 'shifts'].map((name) => TABLE + name))],
]);
const canReadTable = (req: Request, fullName: string) =>
  Promise.resolve(access.get(getSignedInUser(req)?.email ?? '')?.has(fullName) ?? false);

/** Carries out the two statements that server/table-grants.ts can build. */
function runAsUser(_req: Request, statement: string) {
  const [, action, table, email] = /^(GRANT|REVOKE) SELECT ON TABLE (\S+) (?:TO|FROM) `(.+)`$/.exec(statement) ?? [];
  if (!action) throw new Error(`Unexpected statement: ${statement}`);
  const tables = access.get(email) ?? new Set();
  const fullName = table.replace(/`/g, '');
  if (action === 'GRANT') tables.add(fullName);
  else tables.delete(fullName);
  access.set(email, tables);
  return Promise.resolve({ ok: true as const });
}

/** One request in each state that has its own look, so the pages are not empty. */
async function addRequests() {
  await db.exec(`
    INSERT INTO portal.requests
      (requester_id, dataset_id, reason, decision, decided_by, decided_at, access_state, access_error_code) VALUES
      ('1', 'sales', 'Monthly revenue report', 'approved', '2', now(), 'granted', NULL),
      ('5', 'stores', 'Plan a new route', 'approved', '2', now(), 'failed', 'NOT_ALLOWED'),
      ('5', 'inventory', 'Check for shortages', 'rejected', '2', now(), 'not_started', NULL),
      ('5', 'sales', 'Compare two regions', 'pending', NULL, NULL, 'not_started', NULL);
    INSERT INTO portal.requests
      (requester_id, dataset_id, reason, decision, decided_by, decided_at, created_at)
      SELECT '5', 'sales', 'Older request', 'rejected', '2', now(), now() - n * interval '5 days'
      FROM generate_series(2, 10) AS n;
    INSERT INTO portal.audit_log (actor_id, actor_email, action, result, request_id, dataset_id, details) VALUES
      ('1', 'requester@example.com', 'request', 'success', 1, 'sales', NULL),
      ('2', 'owner@example.com', 'approve', 'success', 1, 'sales', NULL),
      ('2', 'owner@example.com', 'grant', 'success', 1, 'sales', NULL),
      ('2', 'owner@example.com', 'grant', 'failed', 2, 'stores', 'NOT_ALLOWED');
  `);
}

// AppKit asks who the app is when it starts. Nothing else may call Databricks.
const client = { currentUser: { me: () => Promise.resolve({ id: 'local-app' }) } } as unknown as WorkspaceClient;

await createApp({
  client,
  plugins: [
    guardedGenie({ spaces: { 'store-performance': 'local-1', 'labor-and-staffing': 'local-2' } }, (req, agentId) =>
      findMissingDatasets(agentId, query, (fullName) => canReadTable(req, fullName))
    ),
    server({ host: '127.0.0.1', port: PORT, staticPath: path.resolve(import.meta.dirname, '../client/dist') }),
  ],
  disableInternalTelemetry: true,
  onPluginsReady(appkit) {
    appkit.server.extend((app) => {
      addGraphqlRoute(app, {
        query,
        transaction: (work) => db.transaction((tx) => work((sql, values) => tx.query(sql, values))),
        canReadTable,
        runAsUser,
      });
    });
  },
});
