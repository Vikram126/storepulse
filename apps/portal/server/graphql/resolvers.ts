import { requireRole, type Context, type Role } from './context';
import { checkPage, toPage, type PageArgs } from './limits';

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
  const { rows } = await context.query(
    `SELECT r.id, u.email AS "requesterEmail", r.dataset_id AS "datasetId", r.reason, r.created_at AS "createdAt",
       r.decision, decider.email AS "decidedByEmail", r.decided_at AS "decidedAt",
       r.access_state AS "recordedAccessState", r.access_error_code AS "accessErrorCode"
     FROM portal.requests r
     JOIN portal.users u ON u.id = r.requester_id
     JOIN portal.datasets d ON d.id = r.dataset_id
     LEFT JOIN portal.users decider ON decider.id = r.decided_by
     WHERE (r.requester_id = $1 OR ($2 AND d.owner_id = $1) OR $3)
       AND ($4::bigint IS NULL OR r.id < $4)
     ORDER BY r.id DESC LIMIT $5`,
    [context.user.id, roles.includes('data_owner'), roles.includes('admin'), after, first + 1]
  );
  const page = toPage(rows as { id: unknown; createdAt: unknown; decidedAt: unknown }[], first);
  const items = page.items.map((row) => ({
    ...row,
    createdAt: toTime(row.createdAt),
    decidedAt: toTime(row.decidedAt),
  }));
  return { ...page, items };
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

export const resolvers = { me, datasets, agents, requests, auditLog };
