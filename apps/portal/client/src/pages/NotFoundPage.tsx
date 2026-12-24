import { Link } from 'react-router';
import { linkClasses, PageHeader } from './parts.tsx';

export function NotFoundPage() {
  return (
    <>
      <PageHeader title="Page not found" />
      <p>
        There is no page at this address.{' '}
        <Link to="/" className={linkClasses}>
          Go to the catalog
        </Link>
      </p>
    </>
  );
}
