// Connects to the live database as you, using your Databricks CLI sign-in.
// The app never uses this file. It connects through the AppKit Lakebase plugin.
import { spawnSync } from 'node:child_process';
import pg from 'pg';

const PROFILE = process.env.DATABRICKS_CONFIG_PROFILE ?? 'storepulse';
const ENDPOINT = 'projects/storepulse/branches/production/endpoints/primary';

export function databricks<Result>(...args: string[]) {
  const result = spawnSync('databricks', [...args, '--profile', PROFILE, '--output', 'json'], { encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout) as Result;
}

export async function connect() {
  const endpoint = databricks<{ status: { hosts: { host: string } } }>('postgres', 'get-endpoint', ENDPOINT);
  const me = databricks<{ userName: string }>('current-user', 'me');
  // A password that works for one hour. It is never printed or saved.
  const credential = databricks<{ token: string }>('postgres', 'generate-database-credential', ENDPOINT);

  const client = new pg.Client({
    host: endpoint.status.hosts.host,
    database: 'databricks_postgres',
    user: me.userName,
    password: credential.token,
    ssl: true,
    connectionTimeoutMillis: 30_000, // The database may need to wake up first.
  });
  await client.connect();
  return client;
}
