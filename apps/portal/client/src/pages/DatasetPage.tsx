import { StatusBadge } from '@storepulse/ui';
import { Link } from 'react-router';
import type { AccessRequest, Dataset } from '../api/queries.ts';
import type { Loaded } from '../api/use-load.ts';
import { RequestForm } from '../requests/RequestForm.tsx';
import { describe } from '../requests/status.ts';
import { ErrorMessage, linkClasses, PageHeader } from './parts.tsx';
import { useResult } from './use-result.tsx';

export interface DatasetDetails {
  /** Undefined if there is no such dataset. */
  dataset?: Dataset;
  /** The person's own newest request for this dataset. */
  request?: AccessRequest;
  /** Only people with the requester role can ask for access. */
  canRequest: boolean;
}

interface DatasetPageProps extends Loaded<DatasetDetails> {
  id: string;
  /** Rejects with a message to show if the request is refused. */
  onRequest: (reason: string) => Promise<unknown>;
}

const isOpen = ({ decision, recordedAccessState }: AccessRequest) =>
  decision === 'pending' || (decision === 'approved' && recordedAccessState !== 'revoked');

export function DatasetPage({ id, data, loading, error, reload, onRequest }: DatasetPageProps) {
  const { result, show } = useResult();

  async function request(reason: string) {
    await onRequest(reason);
    show(`Asked for access to ${id}.`);
    reload();
  }

  function content() {
    if (error) return <ErrorMessage error={error} onRetry={reload} />;
    if (!data) return loading && <p role="status">Loading...</p>;
    if (!data.dataset) return <p>There is no dataset called “{id}”. Check the address, or search the catalog.</p>;
    return (
      <>
        <Details dataset={data.dataset} />
        <Access {...data} dataset={data.dataset} onRequest={request} />
      </>
    );
  }

  return (
    <>
      <PageHeader title={data && !data.dataset ? 'Dataset not found' : id} />
      <p>
        <Link to="/" className={linkClasses}>
          Back to the catalog
        </Link>
      </p>
      {result}
      {content()}
    </>
  );
}

function Details({ dataset }: { dataset: Dataset }) {
  const facts = [
    ['Description', dataset.description],
    ['Classification', dataset.classification],
    ['Owner', dataset.ownerEmail],
    ['Table', dataset.fullName],
    ['Your access', dataset.hasAccess ? 'You have access' : 'No access'],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-[max-content_1fr] sm:gap-y-3">
      {facts.map(([name, value]) => (
        <div key={name} className="max-sm:pb-2 sm:contents">
          <dt className="font-medium">{name}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

interface AccessProps extends DatasetDetails {
  dataset: Dataset;
  onRequest: (reason: string) => Promise<void>;
}

function Access({ dataset, request, canRequest, onRequest }: AccessProps) {
  function next() {
    if (request && isOpen(request)) return null;
    if (dataset.hasAccess) return <p>You can already read this dataset, so there is nothing to ask for.</p>;
    if (!canRequest) return <p>Only people with the requester role can ask for access.</p>;
    return <RequestForm onSubmit={onRequest} />;
  }

  return (
    <section aria-labelledby="request-title" className="space-y-4">
      <h2 id="request-title" className="text-lg font-semibold">
        Request access
      </h2>
      {request && (
        <p className="flex flex-wrap items-center gap-2">
          Your last request: <StatusBadge status={describe(request).status} /> {describe(request).text}
        </p>
      )}
      {next()}
    </section>
  );
}
