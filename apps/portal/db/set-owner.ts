// Changes who owns a dataset in the portal. It changes nothing in Unity Catalog.
// It only shows its plan unless you add --apply.
// Usage: pnpm --filter @storepulse/portal run db:set-owner --dataset shifts --owner someone@example.com [--apply]
//   --remove-role-from <email>  also takes the data owner role away from someone, to undo an earlier change
import { parseArgs } from 'node:util';
import { connect } from './connect';

const { values: options } = parseArgs({
  options: {
    dataset: { type: 'string' },
    owner: { type: 'string' },
    'remove-role-from': { type: 'string' },
    apply: { type: 'boolean', default: false },
  },
});
if (!options.dataset || !options.owner) throw new Error('Add --dataset and --owner.');

const client = await connect();
try {
  await client.query('BEGIN');

  const findUser = async (email: string) => {
    const { rows } = await client.query<{ id: string; email: string }>(
      'SELECT id, email FROM portal.users WHERE email = $1',
      [email.toLowerCase()]
    );
    if (!rows[0]) throw new Error('That person is not in the portal. Add them with db:setup first.');
    return rows[0];
  };

  const owner = await findUser(options.owner);
  const { rows: datasets } = await client.query<{ email: string }>(
    'SELECT o.email FROM portal.datasets d JOIN portal.users o ON o.id = d.owner_id WHERE d.id = $1',
    [options.dataset]
  );
  if (!datasets[0]) throw new Error('That dataset is not in the portal.');

  console.log(`${options.dataset}: owner changes from ${datasets[0].email} to ${owner.email}`);
  await client.query('UPDATE portal.datasets SET owner_id = $1 WHERE id = $2', [owner.id, options.dataset]);
  await client.query(`INSERT INTO portal.user_roles VALUES ($1, 'data_owner') ON CONFLICT DO NOTHING`, [owner.id]);
  console.log(`${owner.email}: has the data owner role`);

  if (options['remove-role-from']) {
    const former = await findUser(options['remove-role-from']);
    const { rows: owned } = await client.query('SELECT id FROM portal.datasets WHERE owner_id = $1', [former.id]);
    if (owned.length) throw new Error(`${former.email} still owns a dataset, so they keep the data owner role.`);
    await client.query(`DELETE FROM portal.user_roles WHERE user_id = $1 AND role = 'data_owner'`, [former.id]);
    console.log(`${former.email}: loses the data owner role`);
  }

  await client.query(options.apply ? 'COMMIT' : 'ROLLBACK');
  console.log(options.apply ? '\nSaved.' : '\nNothing was changed. Add --apply to save this.');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
} finally {
  await client.end();
}
