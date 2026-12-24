import { focusOutline } from '@storepulse/ui';
import { useEffect, useRef, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router';
import type { Account } from '../api/queries.ts';

interface LayoutProps {
  /** Undefined while loading, or if it could not be loaded. */
  account?: Account;
  accountError: string;
  children: ReactNode;
}

export function Layout({ account, accountError, children }: LayoutProps) {
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const shownPath = useRef(pathname);

  // Changing page doesn't reload the browser, so tell screen readers and the keyboard where they are now.
  useEffect(() => {
    if (shownPath.current === pathname) return;
    shownPath.current = pathname;
    window.scrollTo(0, 0);
    mainRef.current?.querySelector('h1')?.focus();
  }, [pathname]);

  const links = [
    { to: '/', name: 'Catalog' },
    { to: '/requests', name: 'Requests' },
    { to: '/chat', name: 'Chat' },
    // Hiding the link is only for tidiness. The server refuses the audit log to anyone else.
    ...(account?.roles.includes('admin') ? [{ to: '/audit', name: 'Audit log' }] : []),
  ];

  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:m-2 focus:rounded-md focus:border focus:bg-background focus:p-3"
      >
        Skip to the page
      </a>
      <header className="border-b">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 p-4">
          <span className="text-lg font-semibold">StorePulse</span>
          <nav aria-label="Main">
            <ul className="flex flex-wrap gap-x-4 gap-y-1">
              {links.map(({ to, name }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    end
                    className={({ isActive }) =>
                      `inline-block rounded-sm py-1 underline-offset-4 hover:underline ${isActive ? 'font-semibold underline' : ''} ${focusOutline}`
                    }
                  >
                    {name}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
          <p role="status" className="min-w-0 text-sm break-words sm:ml-auto">
            {account ? `Signed in as ${account.email}` : accountError ? '' : 'Loading your account...'}
          </p>
        </div>
      </header>
      <main id="main" ref={mainRef} tabIndex={-1} className="mx-auto max-w-5xl space-y-6 p-4 outline-none">
        {accountError && (
          <p role="alert" className="text-destructive">
            Could not load your account: {accountError} Refresh the page to try again.
          </p>
        )}
        {account?.roles.length === 0 && (
          <p className="rounded-md border p-3">
            You do not have a role in the portal yet, so its pages will be refused. Ask an admin to add you.
          </p>
        )}
        {children}
      </main>
    </>
  );
}
