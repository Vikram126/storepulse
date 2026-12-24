import { useId, type ReactNode } from 'react';
import { Button } from './button.tsx';
import { focusOutline } from './classes.ts';

export interface TableColumn<Row> {
  key: string;
  header: string;
  render: (row: Row) => ReactNode;
  align?: 'left' | 'right';
}

export interface TableProps<Row> {
  /** Names the table. Always visible. */
  caption: string;
  /** The first column is the row's header, so it should identify the row. */
  columns: TableColumn<Row>[];
  rows: Row[];
  rowKey: (row: Row) => string;
  loading?: boolean;
  /** Shown instead of the rows. */
  error?: string;
  /** Adds a "Try again" button to the error. */
  onRetry?: () => void;
  emptyMessage?: string;
}

export function Table<Row>({
  caption,
  columns,
  rows,
  rowKey,
  loading = false,
  error,
  onRetry,
  emptyMessage = 'Nothing to show yet.',
}: TableProps<Row>) {
  const captionId = useId();
  const alignment = (column: TableColumn<Row>) => (column.align === 'right' ? 'text-right' : 'text-left');

  function message() {
    if (loading) return <p role="status">Loading...</p>;
    if (error) {
      return (
        <div className="flex flex-col items-center gap-2">
          <p role="alert" className="text-destructive">
            Error: {error}
          </p>
          {onRetry && (
            <Button variant="secondary" onClick={onRetry}>
              Try again
            </Button>
          )}
        </div>
      );
    }
    if (rows.length === 0) return <p>{emptyMessage}</p>;
    return null;
  }

  const currentMessage = message();

  return (
    // Focusable, so a wide table can be scrolled with the arrow keys.
    <div
      role="region"
      aria-labelledby={captionId}
      tabIndex={0}
      className={`overflow-x-auto rounded-md ${focusOutline}`}
    >
      <table className="w-full border-collapse text-sm" aria-busy={loading}>
        <caption id={captionId} className="pb-2 text-left font-medium">
          {caption}
        </caption>
        <thead>
          <tr className="border-b">
            {columns.map((column) => (
              <th key={column.key} scope="col" className={`px-3 py-2 font-medium ${alignment(column)}`}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {currentMessage ? (
            <tr>
              <td colSpan={columns.length} className="px-3 py-6 text-center">
                {currentMessage}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={rowKey(row)} className="border-b">
                {columns.map((column, index) =>
                  index === 0 ? (
                    <th key={column.key} scope="row" className={`px-3 py-2 font-normal ${alignment(column)}`}>
                      {column.render(row)}
                    </th>
                  ) : (
                    <td key={column.key} className={`px-3 py-2 ${alignment(column)}`}>
                      {column.render(row)}
                    </td>
                  )
                )}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
