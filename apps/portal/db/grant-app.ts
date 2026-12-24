// Gives the deployed app the permissions listed in the migrations. Run it once, after
// the database is attached to the app.
// Usage: pnpm --filter @storepulse/portal run db:grant-app
import pg from 'pg';
import { connect, databricks } from './connect';

const app = databricks<{ service_principal_client_id: string }>('apps', 'get', 'storepulse');
const client = await connect();
try {
  await client.query(`GRANT portal_app TO ${pg.escapeIdentifier(app.service_principal_client_id)}`);
  console.log(`The app (${app.service_principal_client_id}) now has the portal_app role.`);
} finally {
  await client.end();
}
