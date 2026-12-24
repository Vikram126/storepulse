export type Role = 'requester' | 'data_owner' | 'admin';
export type Action = 'approve' | 'reject' | 'retryGrant' | 'revoke';

export interface Account {
  email: string;
  roles: Role[];
}

export interface Dataset {
  id: string;
  fullName: string;
  description: string;
  classification: 'Internal' | 'Restricted';
  ownerEmail: string;
  hasAccess: boolean;
}

export interface AccessRequest {
  id: string;
  requesterEmail: string;
  isMine: boolean;
  datasetId: string;
  ownerEmail: string;
  reason: string;
  createdAt: string;
  decision: 'pending' | 'approved' | 'rejected';
  recordedAccessState: 'not_started' | 'granted' | 'failed' | 'revoked';
  accessErrorCode: string | null;
  inProgress: boolean;
  liveAccess: 'working' | 'settling' | 'not_working' | 'unknown' | null;
  allowedActions: Action[];
}

export interface AuditEntry {
  id: string;
  occurredAt: string;
  actorEmail: string;
  action: 'request' | 'approve' | 'reject' | 'grant' | 'revoke';
  result: 'started' | 'success' | 'failed';
  requestId: string | null;
  datasetId: string | null;
  details: string | null;
}

export interface Agent {
  id: string;
  name: string;
  description: string;
  /** Whether the person can read every dataset the agent needs right now. */
  canUse: boolean;
  missingDatasets: { id: string }[];
}

/** Requests made in one week, by what was decided. */
export interface WeekCount {
  /** The Monday, for example 2026-12-21. */
  weekStart: string;
  pending: number;
  approved: number;
  rejected: number;
}

export interface Page<Item> {
  items: Item[];
  /** Null on the last page. */
  nextCursor: string | null;
}

const DATASET_FIELDS = 'id fullName description classification ownerEmail hasAccess';
const REQUEST_FIELDS = `id requesterEmail isMine datasetId ownerEmail reason createdAt decision
  recordedAccessState accessErrorCode inProgress liveAccess allowedActions`;

async function ask<Data>(query: string, variables = {}) {
  const response = await fetch('/api/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query, variables }),
  });
  const result = (await response.json().catch(() => ({}))) as { data?: Data; errors?: { message: string }[] };
  if (result.errors?.length) throw new Error(result.errors[0].message);
  if (!result.data) throw new Error('The portal did not answer. Try again.');
  return result.data;
}

export const loadAccount = async () => (await ask<{ me: Account }>('{ me { email roles } }')).me;

/** Loads every dataset, so that the catalog can search all of them. */
export async function loadDatasets() {
  const datasets: Dataset[] = [];
  let after: string | null = null;
  do {
    const data: { datasets: Page<Dataset> } = await ask(
      `query ($after: ID) { datasets(first: 50, after: $after) { nextCursor items { ${DATASET_FIELDS} } } }`,
      { after }
    );
    datasets.push(...data.datasets.items);
    after = data.datasets.nextCursor;
  } while (after);
  return datasets;
}

export const loadAgents = async () =>
  (
    await ask<{ agents: Page<Agent> }>(
      '{ agents(first: 50) { nextCursor items { id name description canUse missingDatasets { id } } } }'
    )
  ).agents.items;

export const loadRequestCounts = async () =>
  (await ask<{ requestCounts: WeekCount[] }>('{ requestCounts { weekStart pending approved rejected } }'))
    .requestCounts;

export const loadRequests = async (after?: string) =>
  (
    await ask<{ requests: Page<AccessRequest> }>(
      `query ($after: ID) { requests(first: 50, after: $after) { nextCursor items { ${REQUEST_FIELDS} } } }`,
      { after }
    )
  ).requests;

export const loadAuditLog = async (after?: string) =>
  (
    await ask<{ auditLog: Page<AuditEntry> }>(
      `query ($after: ID) {
        auditLog(first: 50, after: $after) {
          nextCursor
          items { id occurredAt actorEmail action result requestId datasetId details }
        }
      }`,
      { after }
    )
  ).auditLog;

export const requestAccess = (datasetId: string, reason: string) =>
  ask(
    `mutation ($datasetId: ID!, $reason: String!) {
      requestAccess(datasetId: $datasetId, reason: $reason) { id }
    }`,
    { datasetId, reason }
  );

export async function act(action: Action, id: string) {
  const data = await ask<Record<Action, AccessRequest>>(
    `mutation ($id: ID!) { ${action}(id: $id) { ${REQUEST_FIELDS} } }`,
    { id }
  );
  return data[action];
}
