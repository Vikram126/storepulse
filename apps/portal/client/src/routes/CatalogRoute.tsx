import { loadDatasets } from '../api/queries.ts';
import { useLoad } from '../api/use-load.ts';
import { CatalogPage } from '../pages/CatalogPage.tsx';

export function CatalogRoute() {
  return <CatalogPage {...useLoad(loadDatasets)} />;
}
