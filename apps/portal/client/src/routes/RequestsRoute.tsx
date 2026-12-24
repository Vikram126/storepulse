import { act, loadRequests, type Account } from '../api/queries.ts';
import { usePages } from '../api/use-load.ts';
import { RequestsPage } from '../pages/RequestsPage.tsx';

export function RequestsRoute({ account }: { account?: Account }) {
  return <RequestsPage {...usePages(loadRequests)} roles={account?.roles ?? []} onAct={act} />;
}
