import { Button, focusOutline } from '@storepulse/ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

export const linkClasses = `rounded-sm underline underline-offset-4 ${focusOutline}`;

/** The page's name, in the browser tab and as its heading. Layout.tsx moves focus here when the page changes. */
export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-3">
      <title>{`${title} | StorePulse`}</title>
      <h1 tabIndex={-1} className="min-w-0 text-2xl font-semibold break-words outline-none">
        {title}
      </h1>
      {children}
    </header>
  );
}

export function ErrorMessage({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <p role="alert" className="text-destructive">
        Error: {error}
      </p>
      <Button variant="secondary" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

export function LoadMore({ loading, onClick }: { loading: boolean; onClick?: () => void }) {
  return (
    onClick && (
      <Button variant="secondary" loading={loading} onClick={onClick}>
        Load more
      </Button>
    )
  );
}

export function DatasetLink({ id }: { id: string }) {
  return (
    <Link to={`/datasets/${encodeURIComponent(id)}`} className={linkClasses}>
      {id}
    </Link>
  );
}

/** For example "Dec 23, 2026, 10:41 PM", in the reader's own language and time zone. */
export function Time({ value }: { value: string }) {
  return (
    <time dateTime={value}>
      {new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
    </time>
  );
}
