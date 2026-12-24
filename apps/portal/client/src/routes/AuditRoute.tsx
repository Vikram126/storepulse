import { loadAuditLog } from '../api/queries.ts';
import { usePages } from '../api/use-load.ts';
import { AuditPage } from '../pages/AuditPage.tsx';

export function AuditRoute() {
  return <AuditPage {...usePages(loadAuditLog)} />;
}
