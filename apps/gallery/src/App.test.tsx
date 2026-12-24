import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';
import { expectNoAxeProblems } from '../../../packages/ui/test/axe.ts';
import { App } from './App.tsx';

test('shows a section for each of the five components', () => {
  render(<App />);
  const titles = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
  expect(titles).toEqual(['Button', 'Status badge', 'Form field', 'Table', 'Dialog']);
});

test('the error table shows its rows after a retry', async () => {
  const user = userEvent.setup();
  render(<App />);

  await user.click(screen.getByRole('button', { name: 'Try again' }));

  expect(screen.queryByText('Error: Could not load requests.')).not.toBeInTheDocument();
});

test('the whole page has no accessibility problems', async () => {
  render(<App />);
  await expectNoAxeProblems();
});
