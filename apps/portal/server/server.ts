import { createApp, genie, server } from '@databricks/appkit';
import { getSignedInEmail } from './signed-in-user';

createApp({
  plugins: [
    // The Genie plugin's routes always run as the signed-in user, never as the app.
    genie({
      spaces: {
        'store-performance': process.env.DATABRICKS_GENIE_SPACE_ID ?? '',
        'labor-and-staffing': process.env.LABOR_GENIE_SPACE_ID ?? '',
      },
    }),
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
    });
  },
}).catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
