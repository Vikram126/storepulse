// Updates the live database. Usage: pnpm --filter @storepulse/portal run db:migrate
// Run it as yourself, so that you own the tables. A table's owner can always change
// its rows, so the app must not own the audit log.
import { connect } from './connect';
import { runMigrations } from './run-migrations';

const client = await connect();
try {
  const done = await runMigrations(client);
  console.log(done.length ? `Applied: ${done.map((migration) => migration.name).join(', ')}` : 'Already up to date.');
} finally {
  await client.end();
}
