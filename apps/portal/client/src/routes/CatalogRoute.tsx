import { loadDatasets } from '../data/api.ts';
import { useLoad } from '../data/use-load.ts';
import { CatalogPage } from '../pages/CatalogPage.tsx';

export function CatalogRoute() {
  return <CatalogPage {...useLoad(loadDatasets)} />;
}
