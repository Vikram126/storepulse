import type { Query } from '../query-with-retry';
import type { Context, Role } from './context';

/** A grant can take a few minutes to work. In the Stage 3 test, every one worked within 2.5 minutes. */
const SETTLING_TIME = '5 minutes';

export interface RequestRow {
  id: unknown;
  requesterId: string;
  requesterEmail: string;
  datasetId: string;
  tableName: string;
  ownerId: string;
  ownerEmail: string;
  reason: string;
  createdAt: Date;
  decision: 'pending' | 'approved' | 'rejected';
  decidedByEmail: string | null;
  decidedAt: Date | null;
  recordedAccessState: 'not_started' | 'granted' | 'failed' | 'revoked';
  accessErrorCode: string | null;
  isLocked: boolean;
  isSettling: boolean;
}

/** Reads requests with everything needed to show them. Times are compared with the database's clock. */
export async function readRequests(query: Query, rest: string, values: unknown[]) {
  const { rows } = await query(
    `SELECT r.id, r.requester_id AS "requesterId", u.email AS "requesterEmail", r.dataset_id AS "datasetId",
       d.full_name AS "tableName", d.owner_id AS "ownerId", o.email AS "ownerEmail", r.reason,
       r.created_at AS "createdAt", r.decision, decider.email AS "decidedByEmail", r.decided_at AS "decidedAt",
       r.access_state AS "recordedAccessState", r.access_error_code AS "accessErrorCode",
       coalesce(r.locked_until > clock_timestamp(), false) AS "isLocked",
       coalesce(r.access_changed_at > clock_timestamp() - interval '${SETTLING_TIME}', false) AS "isSettling"
     FROM portal.requests r
     JOIN portal.users u ON u.id = r.requester_id
     JOIN portal.datasets d ON d.id = r.dataset_id
     JOIN portal.users o ON o.id = d.owner_id
     LEFT JOIN portal.users decider ON decider.id = r.decided_by
     ${rest}`,
    values
  );
  return rows as unknown as RequestRow[];
}

export type Action = 'approve' | 'reject' | 'retryGrant' | 'revoke';

/** Whether this person may ever do this to this request. Admins count as owners of everything. */
export function mayAct(action: Action, row: RequestRow, userId: string, roles: Role[]) {
  if (roles.includes('admin')) return true;
  return action !== 'revoke' && roles.includes('data_owner') && row.ownerId === userId;
}

/** Whether the request is in the right state for this. The database checks this again when it saves. */
function isPossible(action: Action, row: RequestRow, userId: string) {
  if (row.isLocked) return false;
  if (action === 'approve' || action === 'reject') return row.decision === 'pending' && row.requesterId !== userId;
  if (row.decision !== 'approved') return false;
  if (action === 'revoke') return row.recordedAccessState !== 'revoked';
  return row.recordedAccessState === 'not_started' || row.recordedAccessState === 'failed';
}

/** Compares the portal's record with live access. Only possible for the person signed in. */
async function checkAccess(row: RequestRow, context: Context) {
  if (row.requesterId !== context.user.id || row.recordedAccessState !== 'granted') return null;
  try {
    if (await context.canReadTable(row.tableName)) return 'working';
    return row.isSettling ? 'settling' : 'not_working';
  } catch (error) {
    // Say that it is unknown, so that one failed check does not hide the whole list.
    console.error(`Could not check access to ${row.tableName}: ${error instanceof Error ? error.name : 'unknown'}`);
    return 'unknown';
  }
}

export function toRequest(row: RequestRow, context: Context, roles: Role[]) {
  const actions: Action[] = ['approve', 'reject', 'retryGrant', 'revoke'];
  return {
    id: row.id,
    requesterEmail: row.requesterEmail,
    isMine: row.requesterId === context.user.id,
    datasetId: row.datasetId,
    ownerEmail: row.ownerEmail,
    reason: row.reason,
    createdAt: row.createdAt.toISOString(),
    decision: row.decision,
    decidedByEmail: row.decidedByEmail,
    decidedAt: row.decidedAt?.toISOString() ?? null,
    recordedAccessState: row.recordedAccessState,
    accessErrorCode: row.accessErrorCode,
    inProgress: row.isLocked,
    // A function, so Unity Catalog is only asked when the query includes this field.
    liveAccess: () => checkAccess(row, context),
    allowedActions: actions.filter(
      (action) => mayAct(action, row, context.user.id, roles) && isPossible(action, row, context.user.id)
    ),
  };
}
