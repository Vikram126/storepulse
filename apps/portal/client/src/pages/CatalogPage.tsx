import { FormField, Table, type TableColumn } from '@storepulse/ui';
import { useState } from 'react';
import type { Dataset } from '../api/queries.ts';
import type { Loaded } from '../api/use-load.ts';
import { DatasetLink, PageHeader } from './parts.tsx';

const COLUMNS: TableColumn<Dataset>[] = [
  { key: 'id', header: 'Dataset', render: ({ id }) => <DatasetLink id={id} /> },
  { key: 'description', header: 'Description', render: (dataset) => dataset.description },
  { key: 'classification', header: 'Classification', render: (dataset) => dataset.classification },
  { key: 'owner', header: 'Owner', render: (dataset) => dataset.ownerEmail },
  { key: 'access', header: 'Your access', render: ({ hasAccess }) => (hasAccess ? 'You have access' : 'No access') },
];

const ANY = 'any';

export function CatalogPage({ data: datasets = [], loading, error, reload }: Loaded<Dataset[]>) {
  const [search, setSearch] = useState('');
  const [classification, setClassification] = useState(ANY);
  const [access, setAccess] = useState(ANY);

  const words = search.toLowerCase().split(/\s+/);
  const shown = datasets.filter((dataset) => {
    const text = `${dataset.id} ${dataset.description} ${dataset.ownerEmail}`.toLowerCase();
    return (
      words.every((word) => text.includes(word)) &&
      (classification === ANY || dataset.classification === classification) &&
      (access === ANY || dataset.hasAccess === (access === 'yes'))
    );
  });
  const isReady = !loading && !error;

  return (
    <>
      <PageHeader title="Data catalog" />
      <form
        role="search"
        aria-label="Datasets"
        onSubmit={(event) => event.preventDefault()}
        className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]"
      >
        <FormField label="Search">
          {(control) => (
            <input {...control} type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
          )}
        </FormField>
        <FormField label="Classification">
          {(control) => (
            <select {...control} value={classification} onChange={(event) => setClassification(event.target.value)}>
              <option value={ANY}>Any</option>
              <option>Internal</option>
              <option>Restricted</option>
            </select>
          )}
        </FormField>
        <FormField label="Your access">
          {(control) => (
            <select {...control} value={access} onChange={(event) => setAccess(event.target.value)}>
              <option value={ANY}>Any</option>
              <option value="yes">You have access</option>
              <option value="no">No access</option>
            </select>
          )}
        </FormField>
      </form>
      <p role="status" className="text-sm">
        {isReady && `Showing ${shown.length} of ${datasets.length} datasets`}
      </p>
      <Table
        caption="Datasets"
        columns={COLUMNS}
        rows={shown}
        rowKey={(dataset) => dataset.id}
        loading={loading}
        error={error}
        onRetry={reload}
        emptyMessage={datasets.length ? 'No datasets match. Try a different search.' : 'There are no datasets yet.'}
      />
    </>
  );
}
