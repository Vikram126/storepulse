import { Button, StatusBadge, Table, type TableColumn } from '@storepulse/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadAccess, type AccessData, type AccessRequest } from './api.ts';
import { RequestForm } from './RequestForm.tsx';
import { RequestQueue } from './RequestQueue.tsx';
import { describe } from './status.ts';

const MY_COLUMNS: TableColumn<AccessRequest>[] = [
  { key: 'dataset', header: 'Dataset', render: (request) => request.datasetId },
  { key: 'reason', header: 'Reason', render: (request) => request.reason },
  { key: 'status', header: 'Status', render: (request) => <StatusBadge status={describe(request).status} /> },
  { key: 'meaning', header: 'What it means', render: (request) => describe(request).text },
];

/** Two plain forms: ask for access, and decide on requests. Stage 6 turns these into full pages. */
export function AccessPage() {
  const [data, setData] = useState<AccessData>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const messageRef = useRef<HTMLParagraphElement>(null);

  const load = useCallback(async () => {
    try {
      setData(await loadAccess());
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not load requests.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function refresh() {
    setLoading(true);
    void load();
  }

  function showResult(result: string) {
    setMessage(result);
    // The button that was used may now be gone, so move focus to the result.
    messageRef.current?.focus();
    void load();
  }

  const requests = data?.requests.items ?? [];
  const actionable = requests.filter((request) => request.allowedActions.length > 0);
  const mine = requests.filter((request) => request.isMine);
  const decides = data?.me.roles.some((role) => role === 'data_owner' || role === 'admin');

  return (
    <section aria-labelledby="access-title" className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h2 id="access-title">Access to datasets</h2>
        <Button variant="secondary" loading={loading} onClick={refresh}>
          Refresh
        </Button>
      </div>
      <p ref={messageRef} role="status" tabIndex={-1}>
        {message}
      </p>

      {data?.me.roles.includes('requester') && <RequestForm datasets={data.datasets.items} onDone={showResult} />}
      <Table
        caption="Your requests"
        columns={MY_COLUMNS}
        rows={mine}
        rowKey={(request) => request.id}
        loading={loading && !data}
        error={error}
        onRetry={refresh}
        emptyMessage="You have not asked for access to anything."
      />
      {decides && !error && <RequestQueue requests={actionable} onDone={showResult} />}
      {data?.requests.nextCursor && <p>Only the 50 newest requests are shown.</p>}
    </section>
  );
}
