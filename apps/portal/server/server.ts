import { createApp, getCallerContext, getExecutionContext, lakebase, server } from '@databricks/appkit';
import type { Request } from 'express';
import { findMissingDatasets } from './agent-access';
import { addGraphqlRoute } from './graphql/route';
import { guardedGenie, type FindMissing } from './guarded-genie';
import { readWithRetry } from './query-with-retry';
import { getSignedInEmail } from './signed-in-user';
import { canRead } from './table-access';
import { createStatementApi, runStatement } from './table-grants';
import { createTransaction } from './transaction';

// Only a setting. The warehouse is not attached to the app, because grants run as the signed-in
// user. It is not called DATABRICKS_WAREHOUSE_ID, because AppKit would then use it as the app.
const warehouseId = process.env.GRANT_WAREHOUSE_ID;
if (!warehouseId) throw new Error('Set GRANT_WAREHOUSE_ID. See .env.example.');

// Set once the database is ready. Until then, every Genie route is refused.
let findMissing: FindMissing = () => Promise.reject(new Error('Still starting'));

createApp({
  plugins: [
    // The Genie plugin's routes always run as the signed-in user, never as the app.
    guardedGenie(
      {
        spaces: {
          'store-performance': process.env.DATABRICKS_GENIE_SPACE_ID ?? '',
          'labor-and-staffing': process.env.LABOR_GENIE_SPACE_ID ?? '',
        },
      },
      (req, agentId) => findMissing(req, agentId)
    ),
    lakebase(),
    server(),
  ],
  onPluginsReady(appkit) {
    // The database is the app's own, so it is used as the app.
    const query = readWithRetry((sql, values) => appkit.lakebase.query(sql, values));
    const transaction = createTransaction(() => appkit.lakebase.pool.connect());

    // Access to the data is checked as the signed-in user.
    const canReadTable = (req: Request, fullName: string) =>
      appkit
        .asUser(req)
        .run(() =>
          canRead(() => getExecutionContext().client.toLegacyWorkspaceClient().tables.get({ full_name: fullName }))
        );

    findMissing = (req, agentId) => findMissingDatasets(agentId, query, (fullName) => canReadTable(req, fullName));

    appkit.server.extend((app) => {
      app.get('/api/me', (req, res) => {
        const email = getSignedInEmail(req);
        if (!email) {
          res.status(401).json({ error: 'No signed-in user' });
          return;
        }
        res.json({ email });
      });

      addGraphqlRoute(app, {
        query,
        transaction,
        canReadTable,
        runAsUser: (req, statement) =>
          appkit.asUser(req).run(() => {
            const caller = getCallerContext();
            // In development AppKit falls back to the app when there is no user. Never grant as the app.
            if (!caller) throw new Error('No signed-in user. Nothing was run.');
            return runStatement(statement, createStatementApi(caller.client.toLegacyWorkspaceClient(), warehouseId));
          }),
      });
    });
  },
}).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
