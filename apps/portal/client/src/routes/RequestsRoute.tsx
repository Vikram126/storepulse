import { useCallback } from 'react';
import { act, loadRequestCounts, loadRequests, type Account } from '../api/queries.ts';
import { useLoad, usePages } from '../api/use-load.ts';
import { RequestsPage } from '../pages/RequestsPage.tsx';

export function RequestsRoute({ account }: { account?: Account }) {
  const roles = account?.roles ?? [];
  const decides = roles.includes('data_owner') || roles.includes('admin');
  // The server refuses the counts to anyone else, so don't ask.
  const loadCounts = useCallback(() => (decides ? loadRequestCounts() : Promise.resolve(undefined)), [decides]);
  const counts = useLoad(loadCounts);
  return <RequestsPage {...usePages(loadRequests)} counts={counts} roles={roles} onAct={act} />;
}
