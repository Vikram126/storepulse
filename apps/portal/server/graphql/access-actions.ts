import { randomUUID } from 'node:crypto';
import type { Query } from '../query-with-retry';
import { buildStatement, type AccessAction, type Outcome } from '../table-grants';
import { requireRole, type Context } from './context';
import { PublicError } from './errors';
import { mayAct, readRequests, toRequest, type Action } from './request-rows';

/** Longer than a grant can take (see TIME_LIMITS), so it only runs out if the app stopped. */
const LOCK_TIME = '5 minutes';

// Every time below is the database's own clock. clock_timestamp() is the time right now, while
// now() is when the transaction began, which can be earlier if it had to wait for another one.
const UNLOCKED = '(locked_until IS NULL OR locked_until <= clock_timestamp())';
const LOCK = `lock_id = $2, locked_until = CASE WHEN $2::uuid IS NULL THEN NULL
  ELSE clock_timestamp() + interval '${LOCK_TIME}' END`;

const ALREADY_CHANGED = 'Someone else has already acted on this request, or an action is still running. Refresh it.';

interface AuditRow {
  action: 'request' | 'approve' | 'reject' | AccessAction;
  result: 'started' | 'success' | 'failed';
  requestId: unknown;
  datasetId: string;
  details?: string;
}

const addAuditRow = (query: Query, { user }: Context, row: AuditRow) =>
  query(
    `INSERT INTO portal.audit_log (actor_id, actor_email, action, result, request_id, dataset_id, details)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [user.id, user.email, row.action, row.result, row.requestId, row.datasetId, row.details ?? null]
  );

const errorCode = (error: unknown) => (error instanceof Error && 'code' in error ? error.code : undefined);

async function readOne(id: unknown, context: Context) {
  const [row] = await readRequests(context.query, 'WHERE r.id = $1', [id]);
  return row;
}

/** Checks the role and finds the request. The table and person come from the database, never the browser. */
async function findRequest(id: string, action: Action, context: Context) {
  const roles = await requireRole(context, action === 'revoke' ? ['admin'] : ['data_owner', 'admin']);
  const row = /^\d{1,18}$/.test(id) ? await readOne(id, context) : undefined;
  // The same message either way, so nobody can find out which requests exist.
  if (!row || !mayAct(action, row, context.user.id, roles)) {
    throw new PublicError('FORBIDDEN', 'You do not have permission to change this request.');
  }
  return { row, roles };
}

/** Runs the grant or revoke, then saves the result and its audit row together. */
async function changeAccess(
  action: AccessAction,
  statement: string,
  request: { id: unknown; datasetId: string },
  lockId: string,
  context: Context
) {
  const outcome = await context.runAsUser(statement).catch((error: unknown): Outcome => {
    console.error(`Could not run a ${action}: ${error instanceof Error ? error.name : 'unknown error'}`);
    return { ok: false, code: 'NOT_CONFIRMED', certain: false };
  });

  const saved = await context.transaction(async (query) => {
    const { rows } = await query(
      `UPDATE portal.requests SET
         access_state = CASE
           WHEN $3 THEN $4
           WHEN $5 = 'grant' OR access_state = 'not_started' THEN 'failed'
           ELSE access_state -- A failed revoke leaves access as it was.
         END,
         access_error_code = $6,
         access_changed_at = clock_timestamp(),
         -- If the change may still happen, keep the lock until it runs out.
         lock_id = CASE WHEN $7 THEN NULL ELSE lock_id END,
         locked_until = CASE WHEN $7 THEN NULL ELSE locked_until END
       WHERE id = $1 AND lock_id = $2
       RETURNING id`,
      [
        request.id,
        lockId,
        outcome.ok,
        action === 'grant' ? 'granted' : 'revoked',
        action,
        outcome.ok ? null : outcome.code,
        outcome.ok || outcome.certain,
      ]
    );
    await addAuditRow(query, context, {
      action,
      result: outcome.ok ? 'success' : 'failed',
      requestId: request.id,
      datasetId: request.datasetId,
      details: outcome.ok ? undefined : [outcome.code, outcome.reason].filter(Boolean).join(': '),
    });
    return rows.length === 1;
  });
  if (!saved) throw new PublicError('CONFLICT', ALREADY_CHANGED);
}

async function requestAccess(args: { datasetId: string; reason: string }, context: Context) {
  const roles = await requireRole(context, ['requester']);
  const reason = args.reason.trim();
  if (reason.length < 1 || reason.length > 1000) {
    throw new PublicError('BAD_INPUT', 'Give a reason of up to 1,000 characters.');
  }

  const id = await context
    .transaction(async (query) => {
      const { rows } = await query(
        'INSERT INTO portal.requests (requester_id, dataset_id, reason) VALUES ($1, $2, $3) RETURNING id',
        [context.user.id, args.datasetId, reason]
      );
      await addAuditRow(query, context, {
        action: 'request',
        result: 'success',
        requestId: rows[0].id,
        datasetId: args.datasetId,
      });
      return rows[0].id;
    })
    .catch((error: unknown) => {
      if (errorCode(error) === '23505') {
        throw new PublicError('CONFLICT', 'You already have an open request for this dataset.');
      }
      if (errorCode(error) === '23503') throw new PublicError('BAD_INPUT', 'That dataset is not in the catalog.');
      throw error;
    });
  return toRequest(await readOne(id, context), context, roles);
}

async function decide(id: string, action: 'approve' | 'reject', context: Context) {
  const { row, roles } = await findRequest(id, action, context);
  if (row.requesterId === context.user.id) {
    throw new PublicError('FORBIDDEN', 'You cannot decide your own request.');
  }
  // Built first, so that an unsafe name or a missing sign-in stops here with nothing saved.
  const statement = action === 'approve' ? prepare('grant', row, context) : null;
  const lockId = statement ? randomUUID() : null;

  await context.transaction(async (query) => {
    const { rows } = await query(
      `UPDATE portal.requests SET decision = $3, decided_by = $4, decided_at = clock_timestamp(), ${LOCK}
       WHERE id = $1 AND decision = 'pending' AND requester_id <> $4
       RETURNING id`,
      [row.id, lockId, action === 'approve' ? 'approved' : 'rejected', context.user.id]
    );
    if (rows.length === 0) throw new PublicError('CONFLICT', ALREADY_CHANGED);
    await addAuditRow(query, context, { action, result: 'success', requestId: row.id, datasetId: row.datasetId });
  });

  if (statement && lockId) await changeAccess('grant', statement, row, lockId, context);
  return toRequest(await readOne(row.id, context), context, roles);
}

/** Retry and revoke: lock an approved request, record the start, then change access. */
async function changeApproved(id: string, action: 'retryGrant' | 'revoke', context: Context) {
  const { row, roles } = await findRequest(id, action, context);
  const change = action === 'revoke' ? 'revoke' : 'grant';
  const statement = prepare(change, row, context);
  const lockId = randomUUID();
  const states = action === 'revoke' ? ['not_started', 'failed', 'granted'] : ['not_started', 'failed'];

  await context.transaction(async (query) => {
    const { rows } = await query(
      `UPDATE portal.requests SET ${LOCK}
       WHERE id = $1 AND decision = 'approved' AND access_state = ANY ($3::text[]) AND ${UNLOCKED}
       RETURNING id`,
      [row.id, lockId, states]
    );
    if (rows.length === 0) throw new PublicError('CONFLICT', ALREADY_CHANGED);
    await addAuditRow(query, context, {
      action: change,
      result: 'started',
      requestId: row.id,
      datasetId: row.datasetId,
    });
  });

  await changeAccess(change, statement, row, lockId, context);
  return toRequest(await readOne(row.id, context), context, roles);
}

function prepare(action: AccessAction, row: { tableName: string; requesterEmail: string }, context: Context) {
  // The grant must run as this person. Without their token it could only run as the app, so stop.
  if (!context.hasUserToken) throw new PublicError('FORBIDDEN', 'Sign out and in again, then try once more.');
  return buildStatement(action, row.tableName, row.requesterEmail);
}

export const accessActions = {
  requestAccess,
  approve: ({ id }: { id: string }, context: Context) => decide(id, 'approve', context),
  reject: ({ id }: { id: string }, context: Context) => decide(id, 'reject', context),
  retryGrant: ({ id }: { id: string }, context: Context) => changeApproved(id, 'retryGrant', context),
  revoke: ({ id }: { id: string }, context: Context) => changeApproved(id, 'revoke', context),
};
