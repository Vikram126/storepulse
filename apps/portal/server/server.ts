import { createApp, genie, getExecutionContext, lakebase, server } from '@databricks/appkit';
import { addGraphqlRoute } from './graphql/route';
import { readWithRetry } from './query-with-retry';
import { getSignedInEmail } from './signed-in-user';
import { canRead } from './table-access';

createApp({
  plugins: [
    // The Genie plugin's routes always run as the signed-in user, never as the app.
    genie({
      spaces: {
        'store-performance': process.env.DATABRICKS_GENIE_SPACE_ID ?? '',
        'labor-and-staffing': process.env.LABOR_GENIE_SPACE_ID ?? '',
      },
    }),
    lakebase(),
    server(),
  ],
  onPluginsReady(appkit) {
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
        // The database is the app's own, so it is read as the app.
        query: readWithRetry((sql, values) => appkit.lakebase.query(sql, values)),
        // Access to the data is checked as the signed-in user.
        canReadTable: (req, fullName) =>
          appkit
            .asUser(req)
            .run(() =>
              canRead(() => getExecutionContext().client.toLegacyWorkspaceClient().tables.get({ full_name: fullName }))
            ),
      });
    });
  },
}).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
