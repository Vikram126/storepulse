export type Action = 'approve' | 'reject' | 'retryGrant' | 'revoke';

export interface AccessRequest {
  id: string;
  requesterEmail: string;
  isMine: boolean;
  datasetId: string;
  ownerEmail: string;
  reason: string;
  decision: 'pending' | 'approved' | 'rejected';
  recordedAccessState: 'not_started' | 'granted' | 'failed' | 'revoked';
  accessErrorCode: string | null;
  inProgress: boolean;
  liveAccess: 'working' | 'settling' | 'not_working' | 'unknown' | null;
  allowedActions: Action[];
}

export interface AccessData {
  me: { roles: string[] };
  datasets: { items: { id: string; description: string }[] };
  requests: { items: AccessRequest[]; nextCursor: string | null };
}

const REQUEST_FIELDS = `id requesterEmail isMine datasetId ownerEmail reason decision recordedAccessState
  accessErrorCode inProgress liveAccess allowedActions`;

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

export const loadAccess = () =>
  ask<AccessData>(`{
    me { roles }
    datasets(first: 50) { items { id description } }
    requests(first: 50) { nextCursor items { ${REQUEST_FIELDS} } }
  }`);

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
