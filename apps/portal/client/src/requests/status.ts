import type { Status } from '@storepulse/ui';
import type { AccessRequest, Action } from '../api/queries.ts';

const PROBLEMS: Record<string, string> = {
  NOT_ALLOWED: 'The person who tried does not have the right to change access to this table in Databricks.',
  SIGN_IN_AGAIN: 'The person who tried needs to sign out of the portal, sign in again, and then retry.',
  TIMED_OUT: 'Databricks took too long, so it was cancelled.',
  NOT_CONFIRMED: 'Databricks did not confirm the result.',
};
const problem = ({ accessErrorCode }: AccessRequest) =>
  PROBLEMS[accessErrorCode ?? ''] ??
  'Databricks could not make the change. The person who tried may not have the rights.';

/** What to show for a request. "Granted" appears only when Unity Catalog confirms the access works. */
export function describe(request: AccessRequest): { status: Status; text: string } {
  const { decision, recordedAccessState, liveAccess, ownerEmail, inProgress } = request;
  if (decision === 'pending') return { status: 'pending', text: `Waiting for ${ownerEmail} to decide.` };
  if (decision === 'rejected') return { status: 'rejected', text: 'No access was given.' };

  if (recordedAccessState === 'revoked') return { status: 'revoked', text: 'Access was removed.' };
  if (recordedAccessState === 'failed') {
    const wait = inProgress ? ' Wait 5 minutes before trying again.' : '';
    return { status: 'failed', text: `Access may not be working. ${problem(request)}${wait}` };
  }
  if (recordedAccessState === 'not_started') {
    const text = inProgress ? 'Access is being changed now.' : 'Access has not been granted yet.';
    return { status: 'approved', text };
  }

  const failedRevoke = request.accessErrorCode
    ? ` The last attempt to remove access failed, so it is still in place. ${problem(request)}`
    : '';
  switch (liveAccess) {
    case 'working':
      return { status: 'granted', text: `You can read this dataset now.${failedRevoke}` };
    case 'settling':
      return { status: 'approved', text: 'Access was granted, but is not working yet. It can take a few minutes.' };
    case 'not_working':
      return { status: 'approved', text: `Access was granted, but is still not working. Contact ${ownerEmail}.` };
    case 'unknown':
      return { status: 'approved', text: 'Access was granted, but could not be checked. Try again soon.' };
    default:
      // The portal can only check live access for the person signed in.
      return { status: 'approved', text: `The portal recorded a grant.${failedRevoke}` };
  }
}

/** What to say after an action finishes. The decision can be saved even when the grant fails. */
export function resultOf(action: Action, request: AccessRequest) {
  const what = `${request.requesterEmail}'s request for ${request.datasetId}`;
  if (action === 'reject') return `Rejected ${what}.`;
  if (action === 'revoke') {
    return request.recordedAccessState === 'revoked'
      ? `Removed the access from ${what}.`
      : `Could not remove the access from ${what}. ${problem(request)}`;
  }
  return request.recordedAccessState === 'granted'
    ? `Approved ${what}. Databricks accepted the grant.`
    : `${what} is approved, but access was not granted. ${problem(request)}`;
}
