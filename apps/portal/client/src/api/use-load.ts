import { useCallback, useEffect, useRef, useState } from 'react';
import type { Page } from './queries.ts';

export const messageOf = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');

/** What a page needs to show its loading, error and loaded states. */
export interface Loaded<Data> {
  data?: Data;
  loading: boolean;
  error: string;
  reload: () => void;
}

/** Loads data when the page opens. Pass a function that doesn't change between renders. */
export function useLoad<Data>(load: () => Promise<Data>) {
  const [data, setData] = useState<Data>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const latest = useRef(0);

  const run = useCallback(async () => {
    const call = ++latest.current;
    // Only the newest call counts, so a slow older answer can't replace it.
    const isLatest = () => call === latest.current;
    try {
      const answer = await load();
      if (!isLatest()) return;
      setData(answer);
      setError('');
    } catch (caught) {
      if (isLatest()) setError(messageOf(caught));
    } finally {
      if (isLatest()) setLoading(false);
    }
  }, [load]);

  useEffect(() => {
    void run();
    return () => {
      latest.current++;
    };
  }, [run]);

  const reload = useCallback(() => {
    setLoading(true);
    void run();
  }, [run]);

  return { data, loading, error, reload, setData, setError, setLoading };
}

export interface LoadedPages<Item> extends Loaded<Item[]> {
  /** Missing when there is nothing more to load. */
  loadMore?: () => void;
}

/** Like useLoad, for a list that comes in pages. */
export function usePages<Item>(loadPage: (after?: string) => Promise<Page<Item>>): LoadedPages<Item> {
  const { data, loading, error, reload, setData, setError, setLoading } = useLoad<Page<Item>>(loadPage);

  async function addPage(shown: Page<Item>, after: string) {
    setLoading(true);
    try {
      const next = await loadPage(after);
      // If the list was reloaded in the meantime, leave the new one alone.
      setData((now) => (now === shown ? { ...next, items: [...shown.items, ...next.items] } : now));
      setError('');
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setLoading(false);
    }
  }

  const cursor = data?.nextCursor;
  return {
    data: data?.items,
    loading,
    error,
    reload,
    loadMore: data && cursor ? () => void addPage(data, cursor) : undefined,
  };
}
