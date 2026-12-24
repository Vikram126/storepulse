import { act, loadRequests, type Account } from '../data/api.ts';
import { usePages } from '../data/use-load.ts';
import { RequestsPage } from '../pages/RequestsPage.tsx';

export function RequestsRoute({ account }: { account?: Account }) {
  return <RequestsPage {...usePages(loadRequests)} roles={account?.roles ?? []} onAct={act} />;
}
