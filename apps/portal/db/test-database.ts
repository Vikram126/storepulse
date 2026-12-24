import { PGlite } from '@electric-sql/pglite';
import type { ClientBase } from 'pg';
import { runMigrations } from './run-migrations';

/** A real PostgreSQL inside the test, with the same migrations as the live database. */
export async function createTestDatabase() {
  const db = new PGlite();
  // The migration tool expects a pg client. PGlite needs exec() for files with many statements.
  const client = {
    query: async (sql: string | { text: string; values?: unknown[] }, values?: unknown[]) => {
      const text = typeof sql === 'string' ? sql : sql.text;
      const parameters = typeof sql === 'string' ? values : sql.values;
      if (parameters?.length) return db.query(text, parameters);
      const results = await db.exec(text);
      return results[results.length - 1] ?? { rows: [] };
    },
  };
  await runMigrations(client as unknown as ClientBase);
  return db;
}

/** Test people, named after what they can do. */
export async function addTestData(db: PGlite) {
  await db.exec(`
    INSERT INTO portal.users (id, email) VALUES
      ('1', 'requester@example.com'), ('2', 'owner@example.com'), ('3', 'admin@example.com'),
      ('4', 'no-role@example.com'), ('5', 'other-requester@example.com'), ('6', 'other-owner@example.com');
    INSERT INTO portal.user_roles (user_id, role) VALUES
      ('1', 'requester'), ('2', 'data_owner'), ('3', 'admin'), ('5', 'requester'), ('6', 'data_owner');
    INSERT INTO portal.datasets (id, full_name, description, classification, owner_id) VALUES
      ('stores', 'storepulse.storepulse.stores', 'Stores', 'Internal', '2'),
      ('sales', 'storepulse.storepulse.sales', 'Sales', 'Internal', '2'),
      ('inventory', 'storepulse.storepulse.inventory', 'Inventory', 'Internal', '2'),
      ('shifts', 'storepulse.storepulse.shifts', 'Shifts', 'Restricted', '6');
    INSERT INTO portal.agents (id, name, description) VALUES
      ('store-performance', 'Store Performance', 'Sales and stock'),
      ('labor-and-staffing', 'Labor and Staffing', 'Staffing');
    INSERT INTO portal.agent_datasets (agent_id, dataset_id) VALUES
      ('store-performance', 'stores'), ('store-performance', 'sales'), ('store-performance', 'inventory'),
      ('labor-and-staffing', 'stores'), ('labor-and-staffing', 'sales'), ('labor-and-staffing', 'shifts');
  `);
}
