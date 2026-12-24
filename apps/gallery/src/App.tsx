import {
  Button,
  Dialog,
  DialogClose,
  FormField,
  StatusBadge,
  Table,
  type Status,
  type TableColumn,
} from '@storepulse/ui';
import { useState, type ReactNode } from 'react';

const STATUSES: Status[] = ['pending', 'approved', 'rejected', 'granted', 'failed', 'revoked'];

interface Request {
  dataset: string;
  reason: string;
  status: Status;
}

const REQUESTS: Request[] = [
  { dataset: 'sales', reason: 'Monthly revenue report', status: 'granted' },
  { dataset: 'shifts', reason: 'Plan holiday staffing', status: 'pending' },
];

const COLUMNS: TableColumn<Request>[] = [
  { key: 'dataset', header: 'Dataset', render: (request) => request.dataset },
  { key: 'reason', header: 'Reason', render: (request) => request.reason },
  { key: 'status', header: 'Status', render: (request) => <StatusBadge status={request.status} /> },
];

const table = { columns: COLUMNS, rowKey: (request: Request) => request.dataset };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-4 border-t pt-6">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function RetryTable() {
  const [failed, setFailed] = useState(true);
  return (
    <Table
      {...table}
      caption="Error"
      rows={REQUESTS}
      error={failed ? 'Could not load requests.' : undefined}
      onRetry={() => setFailed(false)}
    />
  );
}

export function App() {
  return (
    <main className="mx-auto max-w-3xl space-y-8 p-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">StorePulse component gallery</h1>
        <p>Every shared component and its states. The data on this page is made up.</p>
      </header>

      <Section title="Button">
        <div className="flex flex-wrap gap-3">
          <Button>Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="danger">Danger</Button>
          <Button disabled>Disabled</Button>
          <Button loading>Saving</Button>
        </div>
      </Section>

      <Section title="Status badge">
        <div className="flex flex-wrap gap-3">
          {STATUSES.map((status) => (
            <StatusBadge key={status} status={status} />
          ))}
        </div>
      </Section>

      <Section title="Form field">
        <FormField label="Text input">{(control) => <input {...control} />}</FormField>
        <FormField label="With a hint" hint="One sentence is enough.">
          {(control) => <textarea {...control} rows={2} />}
        </FormField>
        <FormField label="With an error" error="Enter a reason." required>
          {(control) => <input {...control} />}
        </FormField>
        <FormField label="Select">
          {(control) => (
            <select {...control}>
              <option>Store Performance</option>
              <option>Labor and Staffing</option>
            </select>
          )}
        </FormField>
        <FormField label="Disabled">{(control) => <input {...control} disabled />}</FormField>
      </Section>

      <Section title="Table">
        <Table {...table} caption="With rows" rows={REQUESTS} />
        <Table {...table} caption="Loading" rows={[]} loading />
        <Table {...table} caption="Empty" rows={[]} emptyMessage="No requests yet." />
        <RetryTable />
      </Section>

      <Section title="Dialog">
        <div className="flex flex-wrap gap-3">
          <Dialog
            trigger={<Button variant="danger">Revoke access</Button>}
            title="Revoke access?"
            description="They will lose access to the shifts dataset."
          >
            <div className="flex justify-end gap-3">
              <DialogClose>
                <Button variant="secondary">Cancel</Button>
              </DialogClose>
              <DialogClose>
                <Button variant="danger">Revoke</Button>
              </DialogClose>
            </div>
          </Dialog>
          <Dialog trigger={<Button variant="secondary">Title only</Button>} title="A dialog with only a title" />
        </div>
      </Section>
    </main>
  );
}
