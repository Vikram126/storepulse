// Adds the first people, the datasets and the agents to the live database.
// It only shows its plan unless you add --apply. It is safe to run again.
// It never grants access to a table: that is Unity Catalog's job.
// Usage: pnpm --filter @storepulse/portal run db:setup --requester someone@example.com [--apply]
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { connect, databricks } from './connect';

const SCHEMA = 'storepulse.storepulse';
const AGENTS = ['store-performance', 'labor-and-staffing'];

interface Agent {
  id: string;
  title: string;
  description: string;
  tables: string[];
}

const { values: options } = parseArgs({
  options: { requester: { type: 'string' }, apply: { type: 'boolean', default: false } },
});
if (!options.requester) throw new Error('Add --requester and an email address.');

function findUser(email: string) {
  // The address goes into a filter, so allow only characters that emails use.
  if (!/^[\w.+-]+@[\w.-]+$/.test(email)) throw new Error('That is not an email address.');
  const [user] = databricks<{ id: string }[]>('users', 'list', '--filter', `userName eq "${email}"`);
  if (!user) throw new Error('That person is not in the Databricks workspace.');
  return { id: user.id, email: email.toLowerCase() };
}

const me = databricks<{ id: string; userName: string }>('current-user', 'me');
const people = [
  { id: me.id, email: me.userName.toLowerCase(), roles: ['requester', 'data_owner', 'admin'] },
  { ...findUser(options.requester), roles: ['requester'] },
];

// The agents and their tables come from the files that create the agents.
const agents = AGENTS.map((id): Agent => {
  const file = join(import.meta.dirname, '../../../genie', `${id}.json`);
  return { id, ...(JSON.parse(readFileSync(file, 'utf8')) as Omit<Agent, 'id'>) };
});

// Each table's comment in Unity Catalog reads "Classification: Internal. Description...", sometimes
// with a reason before the first full stop.
const datasets = [...new Set(agents.flatMap((agent) => agent.tables))].sort().map((id) => {
  const fullName = `${SCHEMA}.${id}`;
  const { comment } = databricks<{ comment: string }>('tables', 'get', fullName);
  const [, classification, description] = /^Classification: (\w+)[^.]*\. (.*)$/s.exec(comment) ?? [];
  if (!classification) throw new Error(`${fullName} has no classification in its comment.`);
  return { id, fullName, classification, description };
});

console.log('People:');
for (const person of people) console.log(`  ${person.email} (${person.id}): ${person.roles.join(', ')}`);
console.log(`Datasets, all owned by ${people[0].email}:`);
for (const dataset of datasets)
  console.log(`  ${dataset.fullName} (${dataset.classification}): ${dataset.description}`);
console.log('Agents:');
for (const agent of agents) console.log(`  ${agent.title}: needs ${agent.tables.join(', ')}`);

if (!options.apply) {
  console.log('\nNothing was changed. Add --apply to save this.');
} else {
  const client = await connect();
  try {
    await client.query('BEGIN');
    for (const { id, email, roles } of people) {
      await client.query(
        'INSERT INTO portal.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO UPDATE SET email = excluded.email',
        [id, email]
      );
      for (const role of roles) {
        await client.query('INSERT INTO portal.user_roles (user_id, role) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
          id,
          role,
        ]);
      }
    }
    for (const { id, fullName, description, classification } of datasets) {
      await client.query(
        `INSERT INTO portal.datasets (id, full_name, description, classification, owner_id) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET description = excluded.description, classification = excluded.classification`,
        [id, fullName, description, classification, me.id]
      );
    }
    for (const { id, title, description, tables } of agents) {
      await client.query(
        `INSERT INTO portal.agents (id, name, description) VALUES ($1, $2, $3)
         ON CONFLICT (id) DO UPDATE SET name = excluded.name, description = excluded.description`,
        [id, title, description]
      );
      await client.query('DELETE FROM portal.agent_datasets WHERE agent_id = $1 AND dataset_id <> ALL ($2)', [
        id,
        tables,
      ]);
      for (const table of tables) {
        await client.query(
          'INSERT INTO portal.agent_datasets (agent_id, dataset_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [id, table]
        );
      }
    }
    await client.query('COMMIT');
    console.log('\nSaved.');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}
