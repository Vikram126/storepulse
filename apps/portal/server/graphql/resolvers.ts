import { requireRole, type Context, type Role } from './context';
import { accessActions } from './access-actions';
import { PublicError } from './errors';
import { checkPage, MAX_WEEKS, toPage, type PageArgs } from './limits';
import { readRequests, toRequest } from './request-rows';

const ANY_ROLE: Role[] = ['requester', 'data_owner', 'admin'];

interface DatasetRow {
  id: string;
  fullName: string;
  description: string;
  classification: string;
  ownerEmail: string;
}

const DATASET_COLUMNS = `d.id, d.full_name AS "fullName", d.description, d.classification, o.email AS "ownerEmail"`;

const toDataset = (row: DatasetRow, context: Context) => ({
  ...row,
  // A function, so Unity Catalog is only asked when the query includes this field.
  hasAccess: () => context.canReadTable(row.fullName),
});

const toTime = (value: unknown) => (value instanceof Date ? value.toISOString() : null);

async function me(_args: unknown, context: Context) {
  return { ...context.user, roles: await context.roles() };
}

async function datasets(args: PageArgs, context: Context) {
  await requireRole(context, ANY_ROLE);
  const { first, after } = checkPage(args, 'text');
  const { rows } = await context.query(
    `SELECT ${DATASET_COLUMNS}
     FROM portal.datasets d JOIN portal.users o ON o.id = d.owner_id
     WHERE $1::text IS NULL OR d.id > $1
     ORDER BY d.id LIMIT $2`,
    [after, first + 1]
  );
  const page = toPage(rows as unknown as DatasetRow[], first);
  return { ...page, items: page.items.map((row) => toDataset(row, context)) };
}

async function agents(args: PageArgs, context: Context) {
  await requireRole(context, ANY_ROLE);
  const { first, after } = checkPage(args, 'text');
  const { rows } = await context.query(
    `SELECT id, name, description FROM portal.agents
     WHERE $1::text IS NULL OR id > $1
     ORDER BY id LIMIT $2`,
    [after, first + 1]
  );
  const page = toPage(rows as { id: string; name: string; description: string }[], first);

  const needed = await context.query(
    `SELECT a.agent_id AS "agentId", ${DATASET_COLUMNS}
     FROM portal.agent_datasets a
     JOIN portal.datasets d ON d.id = a.dataset_id
     JOIN portal.users o ON o.id = d.owner_id
     WHERE a.agent_id = ANY($1::text[])
     ORDER BY d.id`,
    [page.items.map((agent) => agent.id)]
  );
  const neededRows = needed.rows as unknown as (DatasetRow & { agentId: string })[];

  const items = page.items.map((agent) => {
    const missingDatasets = async () => {
      const own = neededRows.filter((row) => row.agentId === agent.id);
      const readable = await Promise.all(own.map((row) => context.canReadTable(row.fullName)));
      return own.filter((_row, index) => !readable[index]).map((row) => toDataset(row, context));
    };
    return { ...agent, missingDatasets, canUse: async () => (await missingDatasets()).length === 0 };
  });
  return { ...page, items };
}

async function requests(args: PageArgs, context: Context) {
  const roles = await requireRole(context, ANY_ROLE);
  const { first, after } = checkPage(args, 'number');
  const rows = await readRequests(
    context.query,
    `WHERE (r.requester_id = $1 OR ($2 AND d.owner_id = $1) OR $3)
       AND ($4::bigint IS NULL OR r.id < $4)
     ORDER BY r.id DESC LIMIT $5`,
    [context.user.id, roles.includes('data_owner'), roles.includes('admin'), after, first + 1]
  );
  const page = toPage(rows, first);
  return { ...page, items: page.items.map((row) => toRequest(row, context, roles)) };
}

async function requestCounts({ weeks }: { weeks: number }, context: Context) {
  const roles = await requireRole(context, ['data_owner', 'admin']);
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > MAX_WEEKS) {
    throw new PublicError('BAD_INPUT', `"weeks" must be between 1 and ${MAX_WEEKS}.`);
  }
  // Starts from a list of weeks, so that a week with no requests is still there.
  const { rows } = await context.query(
    `SELECT to_char(w.start, 'YYYY-MM-DD') AS "weekStart",
       count(r.id) FILTER (WHERE r.decision = 'pending')::int AS pending,
       count(r.id) FILTER (WHERE r.decision = 'approved')::int AS approved,
       count(r.id) FILTER (WHERE r.decision = 'rejected')::int AS rejected
     FROM (SELECT date_trunc('week', now() AT TIME ZONE 'UTC') - n * interval '1 week' AS start
           FROM generate_series(0, $1::int - 1) AS n) w
     LEFT JOIN (portal.requests r JOIN portal.datasets d ON d.id = r.dataset_id AND ($2 OR d.owner_id = $3))
       ON date_trunc('week', r.created_at AT TIME ZONE 'UTC') = w.start
     GROUP BY w.start ORDER BY w.start`,
    [weeks, roles.includes('admin'), context.user.id]
  );
  return rows;
}

async function auditLog(args: PageArgs, context: Context) {
  await requireRole(context, ['admin']);
  const { first, after } = checkPage(args, 'number');
  const { rows } = await context.query(
    `SELECT id, occurred_at AS "occurredAt", actor_email AS "actorEmail", action, result,
       request_id AS "requestId", dataset_id AS "datasetId", details
     FROM portal.audit_log
     WHERE $1::bigint IS NULL OR id < $1
     ORDER BY id DESC LIMIT $2`,
    [after, first + 1]
  );
  const page = toPage(rows as { id: unknown; occurredAt: unknown }[], first);
  return { ...page, items: page.items.map((row) => ({ ...row, occurredAt: toTime(row.occurredAt) })) };
}

export const resolvers = { me, datasets, agents, requests, requestCounts, auditLog, ...accessActions };
