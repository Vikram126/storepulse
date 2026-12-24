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

// On phones each row becomes a stack of labeled lines. Changing how a table is displayed can make
// browsers forget that it is a table, so every part below also states its role.
// The label is only for the eye (the empty text after "/"). Screen readers use the column header.
const cellClasses =
  "px-3 py-2 max-sm:block max-sm:px-0 max-sm:py-1 max-sm:break-words max-sm:before:block max-sm:before:text-xs max-sm:before:font-medium max-sm:before:text-muted-foreground max-sm:before:content-[attr(data-label)_/_'']";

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
  const alignment = (column: TableColumn<Row>) => (column.align === 'right' ? 'sm:text-right' : 'text-left');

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
      <table role="table" className="w-full border-collapse text-sm max-sm:block" aria-busy={loading}>
        <caption id={captionId} className="pb-2 text-left font-medium max-sm:block">
          {caption}
        </caption>
        <thead role="rowgroup" className="max-sm:sr-only">
          <tr role="row" className="border-b">
            {columns.map((column) => (
              <th
                key={column.key}
                role="columnheader"
                scope="col"
                className={`px-3 py-2 font-medium ${alignment(column)}`}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="max-sm:block">
          {currentMessage ? (
            <tr role="row" className="max-sm:block">
              <td role="cell" colSpan={columns.length} className="px-3 py-6 text-center max-sm:block">
                {currentMessage}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={rowKey(row)} role="row" className="border-b max-sm:block max-sm:py-2">
                {columns.map((column, index) =>
                  index === 0 ? (
                    <th
                      key={column.key}
                      role="rowheader"
                      scope="row"
                      data-label={column.header}
                      className={`font-normal ${cellClasses} ${alignment(column)}`}
                    >
                      {column.render(row)}
                    </th>
                  ) : (
                    <td
                      key={column.key}
                      role="cell"
                      data-label={column.header}
                      className={`${cellClasses} ${alignment(column)}`}
                    >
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
