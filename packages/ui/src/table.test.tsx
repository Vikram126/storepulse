import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test, vi } from 'vitest';
import { expectNoAxeProblems } from '../test/axe.ts';
import { Table, type TableColumn } from './table.tsx';

interface Dataset {
  name: string;
  rows: number;
}

const columns: TableColumn<Dataset>[] = [
  { key: 'name', header: 'Dataset', render: (row) => row.name },
  { key: 'rows', header: 'Rows', render: (row) => row.rows, align: 'right' },
];
const datasets = [
  { name: 'stores', rows: 3 },
  { name: 'sales', rows: 7 },
];
const props = { caption: 'Datasets', columns, rows: datasets, rowKey: (row: Dataset) => row.name };

test('has a name, column headers and row headers', () => {
  render(<Table {...props} />);

  expect(screen.getByRole('table', { name: 'Datasets' })).toBeInTheDocument();
  expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(['Dataset', 'Rows']);
  expect(screen.getAllByRole('rowheader').map((cell) => cell.textContent)).toEqual(['stores', 'sales']);
  expect(screen.getByRole('cell', { name: '7' })).toBeInTheDocument();
});

// On phones the rows are stacked with CSS, and browsers can then drop a table's built-in meaning.
// jsdom has no layout, so check the written roles here. The portal's e2e tests check a real browser.
test('states its roles, so it is still a table when the rows are stacked', () => {
  const { container } = render(<Table {...props} />);

  const roles = (selector: string) =>
    [...container.querySelectorAll(selector)].map((element) => element.getAttribute('role'));
  expect(roles('table')).toEqual(['table']);
  expect(roles('thead, tbody')).toEqual(['rowgroup', 'rowgroup']);
  expect(roles('tr')).toEqual(['row', 'row', 'row']);
  expect(roles('thead th')).toEqual(['columnheader', 'columnheader']);
  expect(roles('tbody th')).toEqual(['rowheader', 'rowheader']);
  expect(roles('td')).toEqual(['cell', 'cell']);
});

test('can be focused, so it can be scrolled with the keyboard', async () => {
  const user = userEvent.setup();
  render(<Table {...props} />);

  await user.tab();

  expect(screen.getByRole('region', { name: 'Datasets' })).toHaveFocus();
});

test('shows a loading message instead of old rows', () => {
  render(<Table {...props} loading />);

  expect(screen.getByRole('status')).toHaveTextContent('Loading...');
  expect(screen.queryByText('stores')).not.toBeInTheDocument();
});

test('shows a message when there are no rows', () => {
  render(<Table {...props} rows={[]} emptyMessage="No datasets match." />);

  expect(screen.getByText('No datasets match.')).toBeInTheDocument();
});

test('shows an error that can be retried with the keyboard', async () => {
  const user = userEvent.setup();
  const onRetry = vi.fn();
  render(<Table {...props} error="Could not load datasets." onRetry={onRetry} />);

  expect(screen.getByRole('alert')).toHaveTextContent('Error: Could not load datasets.');
  await user.tab();
  await user.tab();
  await user.keyboard('{Enter}');

  expect(onRetry).toHaveBeenCalledOnce();
});

test.each([
  ['with rows', {}],
  ['loading', { loading: true }],
  ['empty', { rows: [] }],
  ['with an error', { error: 'Could not load datasets.', onRetry: () => {} }],
])('has no accessibility problems %s', async (_state, extra) => {
  render(<Table {...props} {...extra} />);
  await expectNoAxeProblems();
});
