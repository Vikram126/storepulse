import { Button, StatusBadge, Table, type TableColumn } from '@storepulse/ui';
import type { AccessRequest, Action, Role, WeekCount } from '../api/queries.ts';
import type { Loaded, LoadedPages } from '../api/use-load.ts';
import { RequestQueue } from '../requests/RequestQueue.tsx';
import { describe } from '../requests/status.ts';
import { DatasetLink, LoadMore, PageHeader, Time } from './parts.tsx';
import { RequestsChart } from './RequestsChart.tsx';
import { useResult } from './use-result.tsx';

const MY_COLUMNS: TableColumn<AccessRequest>[] = [
  { key: 'dataset', header: 'Dataset', render: (request) => <DatasetLink id={request.datasetId} /> },
  { key: 'reason', header: 'Reason', render: (request) => request.reason },
  { key: 'asked', header: 'Asked', render: (request) => <Time value={request.createdAt} /> },
  { key: 'status', header: 'Status', render: (request) => <StatusBadge status={describe(request).status} /> },
  { key: 'meaning', header: 'What it means', render: (request) => describe(request).text },
];

interface RequestsPageProps extends LoadedPages<AccessRequest> {
  /** Decides what to show. The server checks the role again for everything. */
  roles: Role[];
  counts: Loaded<WeekCount[] | undefined>;
  onAct: (action: Action, id: string) => Promise<AccessRequest>;
}

export function RequestsPage({ data, loading, error, reload, loadMore, roles, counts, onAct }: RequestsPageProps) {
  const { result, show } = useResult();
  const requests = data ?? [];
  const actionable = requests.filter((request) => request.allowedActions.length > 0);
  const mine = requests.filter((request) => request.isMine);
  const decides = roles.includes('data_owner') || roles.includes('admin');

  function reloadAll() {
    reload();
    counts.reload();
  }

  function showResult(message: string) {
    show(message);
    reloadAll();
  }

  return (
    <>
      <PageHeader title="Requests">
        <Button variant="secondary" loading={loading} onClick={reloadAll}>
          Refresh
        </Button>
      </PageHeader>
      {result}
      {decides && !error && (
        <RequestQueue requests={actionable} loading={loading && !data} onAct={onAct} onDone={showResult} />
      )}
      <Table
        caption="Your requests"
        columns={MY_COLUMNS}
        rows={mine}
        rowKey={(request) => request.id}
        loading={loading && !data}
        error={error}
        onRetry={reload}
        emptyMessage="You have not asked for access to anything."
      />
      <LoadMore loading={loading} onClick={loadMore} />
      {decides && <RequestsChart {...counts} />}
    </>
  );
}
