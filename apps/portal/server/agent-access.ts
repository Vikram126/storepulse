import type { Query } from './query-with-retry';

/** Lists the datasets an agent needs that this person can't read. Null if the portal has no such agent. */
export async function findMissingDatasets(
  agentId: string,
  query: Query,
  canReadTable: (fullName: string) => Promise<boolean>
) {
  const { rows } = await query(
    `SELECT d.id, d.full_name AS "fullName"
     FROM portal.agent_datasets a JOIN portal.datasets d ON d.id = a.dataset_id
     WHERE a.agent_id = $1 ORDER BY d.id`,
    [agentId]
  );
  // An agent with no datasets listed is refused too. Otherwise "all of nothing" would let everyone in.
  if (rows.length === 0) return null;
  const readable = await Promise.all(rows.map((row) => canReadTable(String(row.fullName))));
  return rows.filter((_row, index) => !readable[index]).map((row) => String(row.id));
}
