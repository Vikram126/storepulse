import { useCallback } from 'react';
import { useParams } from 'react-router';
import { loadAccount, loadDatasets, loadRequests, requestAccess } from '../api/queries.ts';
import { useLoad } from '../api/use-load.ts';
import { DatasetPage } from '../pages/DatasetPage.tsx';

export function DatasetRoute() {
  const { id = '' } = useParams();
  // The key starts the page again for each dataset, so one never shows another's details.
  return <DatasetDetailsRoute key={id} id={id} />;
}

function DatasetDetailsRoute({ id }: { id: string }) {
  const load = useCallback(async () => {
    const [account, datasets, requests] = await Promise.all([loadAccount(), loadDatasets(), loadRequests()]);
    return {
      dataset: datasets.find((dataset) => dataset.id === id),
      // The newest request comes first.
      request: requests.items.find((request) => request.isMine && request.datasetId === id),
      canRequest: account.roles.includes('requester'),
    };
  }, [id]);
  return <DatasetPage id={id} {...useLoad(load)} onRequest={(reason) => requestAccess(id, reason)} />;
}
