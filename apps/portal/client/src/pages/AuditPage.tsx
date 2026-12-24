import { Table, type TableColumn } from '@storepulse/ui';
import type { AuditEntry } from '../api/queries.ts';
import type { LoadedPages } from '../api/use-load.ts';
import { LoadMore, PageHeader, Time } from './parts.tsx';

const RESULTS: Record<AuditEntry['result'], string> = { started: 'Started', success: 'Success', failed: 'Failed' };
const ACTIONS: Record<AuditEntry['action'], string> = {
  request: 'Request',
  approve: 'Approve',
  reject: 'Reject',
  grant: 'Grant access',
  revoke: 'Revoke access',
};

const COLUMNS: TableColumn<AuditEntry>[] = [
  { key: 'when', header: 'When', render: (entry) => <Time value={entry.occurredAt} /> },
  { key: 'who', header: 'Who', render: (entry) => entry.actorEmail },
  { key: 'action', header: 'Action', render: (entry) => ACTIONS[entry.action] },
  { key: 'dataset', header: 'Dataset', render: (entry) => entry.datasetId ?? 'None' },
  { key: 'request', header: 'Request', render: (entry) => entry.requestId ?? 'None' },
  { key: 'result', header: 'Result', render: (entry) => RESULTS[entry.result] },
  { key: 'details', header: 'Details', render: (entry) => entry.details ?? 'None' },
];

export function AuditPage({ data, loading, error, reload, loadMore }: LoadedPages<AuditEntry>) {
  return (
    <>
      <PageHeader title="Audit log" />
      <p>Every request, decision, grant and revoke, newest first.</p>
      <Table
        caption="Audit log entries"
        columns={COLUMNS}
        rows={data ?? []}
        rowKey={(entry) => entry.id}
        loading={loading && !data}
        error={error}
        onRetry={reload}
        emptyMessage="Nothing has been recorded yet."
      />
      <LoadMore loading={loading} onClick={loadMore} />
    </>
  );
}
