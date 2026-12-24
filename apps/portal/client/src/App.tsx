// Changed from the Databricks AppKit template (Apache-2.0). See NOTICE.
import { Route, Routes } from 'react-router';
import { loadAccount } from './api/queries.ts';
import { useLoad } from './api/use-load.ts';
import { Layout } from './pages/Layout.tsx';
import { NotFoundPage } from './pages/NotFoundPage.tsx';
import { AuditRoute } from './routes/AuditRoute.tsx';
import { CatalogRoute } from './routes/CatalogRoute.tsx';
import { ChatRoute } from './routes/ChatRoute.tsx';
import { DatasetRoute } from './routes/DatasetRoute.tsx';
import { RequestsRoute } from './routes/RequestsRoute.tsx';

// Files in pages/ only lay out what they are given. Files in routes/ load it from the API.
// A demo can show the same pages with sample data.
export default function App() {
  const { data: account, error } = useLoad(loadAccount);
  return (
    <Layout account={account} accountError={error}>
      <Routes>
        <Route path="/" element={<CatalogRoute />} />
        <Route path="/datasets/:id" element={<DatasetRoute />} />
        <Route path="/requests" element={<RequestsRoute account={account} />} />
        <Route path="/audit" element={<AuditRoute />} />
        <Route path="/chat" element={<ChatRoute />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Layout>
  );
}
