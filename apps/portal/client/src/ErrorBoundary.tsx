// Changed from the Databricks AppKit template (Apache-2.0). See NOTICE.
import { Button } from '@storepulse/ui';
import { Component, type ReactNode } from 'react';

/** Shows a plain message if a page crashes. The details go to the browser's console. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    console.error('The page crashed:', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="mx-auto max-w-5xl space-y-4 p-4">
        <h1 className="text-2xl font-semibold">Something went wrong</h1>
        <p role="alert">This page stopped working. Reload it to try again.</p>
        <Button onClick={() => window.location.reload()}>Reload the page</Button>
      </main>
    );
  }
}
