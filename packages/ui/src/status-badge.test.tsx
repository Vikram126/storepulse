import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { expectNoAxeProblems } from '../test/axe.ts';
import { StatusBadge, type Status } from './status-badge.tsx';

const labels: [Status, string][] = [
  ['pending', 'Pending'],
  ['approved', 'Approved'],
  ['rejected', 'Rejected'],
  ['granted', 'Granted'],
  ['failed', 'Failed'],
  ['revoked', 'Revoked'],
];

test.each(labels)('%s is shown as text, not only color', (status, label) => {
  render(<StatusBadge status={status} />);
  expect(screen.getByText(label)).toBeInTheDocument();
});

test('has no accessibility problems', async () => {
  render(labels.map(([status]) => <StatusBadge key={status} status={status} />));
  await expectNoAxeProblems();
});
