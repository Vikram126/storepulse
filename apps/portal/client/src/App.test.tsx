// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe as group, expect, test, vi } from 'vitest';
import { expectNoAxeProblems } from '../../../../../packages/ui/test/axe.ts';
import { AccessPage } from './AccessPage.tsx';
import type { AccessRequest } from './api.ts';
import { describe } from './status.ts';

const REQUEST: AccessRequest = {
  id: '7',
  requesterEmail: 'requester@example.com',
  isMine: false,
  datasetId: 'sales',
  ownerEmail: 'owner@example.com',
  reason: 'Monthly report',
  decision: 'pending',
  recordedAccessState: 'not_started',
  accessErrorCode: null,
  inProgress: false,
  liveAccess: null,
  allowedActions: ['approve', 'reject'],
};
const APPROVED: AccessRequest = { ...REQUEST, decision: 'approved', allowedActions: [] };

let requests: AccessRequest[];
let roles: string[];
let answer: (query: string) => object;
const sent = vi.fn();

beforeEach(() => {
  requests = [];
  roles = ['requester', 'data_owner', 'admin'];
  answer = () => ({ data: {} });
  sent.mockReset();
  vi.stubGlobal('fetch', (_url: string, options: { body: string }) => {
    const { query, variables } = JSON.parse(options.body) as { query: string; variables: object };
    if (query.startsWith('mutation')) {
      sent(/\{ *\s*(\w+)\(/.exec(query)?.[1], variables);
      return Promise.resolve(Response.json(answer(query)));
    }
    const data = {
      me: { roles },
      datasets: { items: [{ id: 'sales', description: 'Sales' }] },
      requests: { items: requests, nextCursor: null },
    };
    return Promise.resolve(Response.json({ data }));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

group('request form', () => {
  test('can be filled in and sent with the keyboard alone', async () => {
    const user = userEvent.setup();
    render(<AccessPage />);
    const dataset = await screen.findByLabelText('Dataset (required)');
    dataset.focus();
    await user.selectOptions(dataset, 'sales');
    await user.tab();
    await user.keyboard('Monthly report');
    await user.tab();
    await user.keyboard('{Enter}');

    const result = await screen.findByText('Asked for access to sales.');
    expect(result).toHaveFocus();
    expect(sent).toHaveBeenCalledWith('requestAccess', { datasetId: 'sales', reason: 'Monthly report' });
  });

  test('says what is missing, and sends nothing', async () => {
    render(<AccessPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Request access' }));
    expect(screen.getByText('Error: Choose a dataset.')).toBeVisible();
    expect(screen.getByText('Error: Give a reason.')).toBeVisible();
    expect(sent).not.toHaveBeenCalled();
  });

  test('keeps what was typed if the request is refused', async () => {
    answer = () => ({ errors: [{ message: 'You already have an open request for this dataset.' }] });
    render(<AccessPage />);
    await userEvent.selectOptions(await screen.findByLabelText('Dataset (required)'), 'sales');
    await userEvent.type(screen.getByLabelText('Reason (required)'), 'Report');
    await userEvent.click(screen.getByRole('button', { name: 'Request access' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already have an open request');
    expect(screen.getByLabelText('Reason (required)')).toHaveValue('Report');
  });
});

group('queue', () => {
  test('approving reports a failed grant honestly', async () => {
    requests = [REQUEST];
    answer = () => ({
      data: { approve: { ...APPROVED, recordedAccessState: 'failed', accessErrorCode: 'NOT_ALLOWED' } },
    });
    render(<AccessPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Approve requester@example.com, sales' }));
    expect(await screen.findByText(/is approved, but access was not granted/)).toHaveFocus();
    expect(sent).toHaveBeenCalledWith('approve', { id: '7' });
  });

  test('revoking asks first', async () => {
    requests = [{ ...APPROVED, recordedAccessState: 'granted', allowedActions: ['revoke'] }];
    answer = () => ({ data: { revoke: { ...APPROVED, recordedAccessState: 'revoked' } } });
    render(<AccessPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke requester@example.com, sales' }));
    expect(sent).not.toHaveBeenCalled();
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Revoke access?' })).getByRole('button', { name: 'Revoke access' })
    );
    expect(await screen.findByText(/Removed the access/)).toBeInTheDocument();
    expect(sent).toHaveBeenCalledWith('revoke', { id: '7' });
  });

  test('is hidden from someone who only requests', async () => {
    roles = ['requester'];
    render(<AccessPage />);
    expect(await screen.findByText('You have not asked for access to anything.')).toBeVisible();
    expect(screen.queryByText('Requests you can act on')).not.toBeInTheDocument();
  });
});

group('page', () => {
  test('an error can be tried again', async () => {
    const working = globalThis.fetch;
    vi.stubGlobal('fetch', () => Promise.resolve(Response.json({ errors: [{ message: 'Database is asleep' }] })));
    render(<AccessPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Database is asleep');
    vi.stubGlobal('fetch', working);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('You have not asked for access to anything.')).toBeVisible();
  });

  test('has no accessibility problems', async () => {
    requests = [
      REQUEST,
      { ...APPROVED, id: '8', isMine: true, recordedAccessState: 'granted', liveAccess: 'settling' },
    ];
    render(<AccessPage />);
    await screen.findByText(/It can take a few minutes/);
    await expectNoAxeProblems();
  });
});

group('what a status says', () => {
  const granted: AccessRequest = { ...APPROVED, recordedAccessState: 'granted' };

  test.each<[AccessRequest['liveAccess'], string, string]>([
    ['working', 'granted', 'You can read this dataset now.'],
    ['settling', 'approved', 'It can take a few minutes.'],
    ['not_working', 'approved', 'Contact owner@example.com.'],
    ['unknown', 'approved', 'could not be checked'],
    [null, 'approved', 'The portal recorded a grant.'],
  ])('recorded as granted, live access %s', (liveAccess, status, text) => {
    const shown = describe({ ...granted, liveAccess });
    expect(shown.status).toBe(status);
    expect(shown.text).toContain(text);
  });

  test('a failed revoke says that access is still in place', () => {
    expect(describe({ ...granted, accessErrorCode: 'NOT_ALLOWED' }).text).toContain('still in place');
  });
});
