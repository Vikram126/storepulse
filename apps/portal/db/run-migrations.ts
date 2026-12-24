import { join } from 'node:path';
import { runner } from 'node-pg-migrate';
import type { ClientBase } from 'pg';

/** Runs every migration in db/migrations that this database hasn't had yet, in order. */
export function runMigrations(dbClient: ClientBase) {
  return runner({
    dbClient,
    dir: join(import.meta.dirname, 'migrations'),
    direction: 'up',
    schema: 'portal',
    createSchema: true,
    migrationsTable: 'migrations',
    log: () => {},
  });
}
