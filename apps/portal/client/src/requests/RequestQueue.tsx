import { Button, Dialog, DialogClose, StatusBadge, Table, type TableColumn } from '@storepulse/ui';
import { useState } from 'react';
import type { AccessRequest, Action } from '../api/queries.ts';
import { messageOf } from '../api/use-load.ts';
import { Time } from '../pages/parts.tsx';
import { describe, resultOf } from './status.ts';

const LABELS: Record<Action, string> = {
  approve: 'Approve',
  reject: 'Reject',
  retryGrant: 'Retry grant',
  revoke: 'Revoke',
};

interface RequestQueueProps {
  requests: AccessRequest[];
  loading: boolean;
  /** Rejects with a message to show if the action is refused. */
  onAct: (action: Action, id: string) => Promise<AccessRequest>;
  /** Called with a message once an action ends, whether or not it worked. */
  onDone: (message: string) => void;
}

/** Requests that the signed-in person can act on. */
export function RequestQueue({ requests, loading, onAct, onDone }: RequestQueueProps) {
  const [running, setRunning] = useState<string | null>(null);

  async function run(action: Action, request: AccessRequest) {
    if (running) return;
    setRunning(`${action} ${request.id}`);
    try {
      onDone(resultOf(action, await onAct(action, request.id)));
    } catch (error) {
      onDone(`Error: ${messageOf(error)}`);
    } finally {
      setRunning(null);
    }
  }

  function renderAction(action: Action, request: AccessRequest) {
    const isRunning = running === `${action} ${request.id}`;
    // Screen readers hear which request each button is for.
    const name = `${LABELS[action]} ${request.requesterEmail}, ${request.datasetId}`;
    if (action !== 'revoke') {
      return (
        <Button
          key={action}
          variant={action === 'reject' ? 'danger' : 'secondary'}
          loading={isRunning}
          aria-label={name}
          onClick={() => void run(action, request)}
        >
          {LABELS[action]}
        </Button>
      );
    }
    return (
      <Dialog
        key={action}
        trigger={
          <Button variant="danger" loading={isRunning} aria-label={name}>
            {LABELS[action]}
          </Button>
        }
        title="Revoke access?"
        description={`${request.requesterEmail} will no longer be able to read ${request.datasetId}.`}
      >
        <div className="flex justify-end gap-3">
          <DialogClose>
            <Button variant="secondary">Cancel</Button>
          </DialogClose>
          <DialogClose>
            <Button variant="danger" onClick={() => void run(action, request)}>
              Revoke access
            </Button>
          </DialogClose>
        </div>
      </Dialog>
    );
  }

  const columns: TableColumn<AccessRequest>[] = [
    { key: 'person', header: 'Person', render: (request) => request.requesterEmail },
    { key: 'dataset', header: 'Dataset', render: (request) => request.datasetId },
    { key: 'reason', header: 'Reason', render: (request) => request.reason },
    { key: 'asked', header: 'Asked', render: (request) => <Time value={request.createdAt} /> },
    {
      key: 'status',
      header: 'Status',
      render: (request) => {
        const { status, text } = describe(request);
        return (
          <>
            <StatusBadge status={status} />
            <p className="leading-normal">{text}</p>
          </>
        );
      },
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (request) => (
        <div className="flex flex-wrap gap-2">
          {request.allowedActions.map((action) => renderAction(action, request))}
        </div>
      ),
    },
  ];

  return (
    <Table
      caption="Requests you can act on"
      columns={columns}
      rows={requests}
      rowKey={(request) => request.id}
      loading={loading}
      emptyMessage="Nothing is waiting for you."
    />
  );
}
