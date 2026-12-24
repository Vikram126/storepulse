import { loadAuditLog } from '../data/api.ts';
import { usePages } from '../data/use-load.ts';
import { AuditPage } from '../pages/AuditPage.tsx';

export function AuditRoute() {
  return <AuditPage {...usePages(loadAuditLog)} />;
}
