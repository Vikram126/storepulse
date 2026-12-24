// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe as group, expect, test, vi } from 'vitest';
import { expectNoAxeProblems } from '../../../../packages/ui/test/axe.ts';
import App from './App.tsx';
import type { AccessRequest, AuditEntry, Dataset, Role } from './api/queries.ts';
import { describe } from './requests/status.ts';

const dataset = (id: string, parts: Partial<Dataset> = {}): Dataset => ({
  id,
  fullName: `storepulse.storepulse.${id}`,
  description: `About ${id}`,
  classification: 'Internal',
  ownerEmail: 'owner@example.com',
  hasAccess: false,
  ...parts,
});
const REQUEST: AccessRequest = {
  id: '7',
  requesterEmail: 'requester@example.com',
  isMine: false,
  datasetId: 'sales',
  ownerEmail: 'owner@example.com',
  reason: 'Monthly report',
  createdAt: '2026-12-01T09:00:00.000Z',
  decision: 'pending',
  recordedAccessState: 'not_started',
  accessErrorCode: null,
  inProgress: false,
  liveAccess: null,
  allowedActions: ['approve', 'reject'],
};
const APPROVED: AccessRequest = { ...REQUEST, decision: 'approved', allowedActions: [] };
const ENTRY: AuditEntry = {
  id: '3',
  occurredAt: '2026-12-01T09:00:00.000Z',
  actorEmail: 'admin@example.com',
  action: 'grant',
  result: 'failed',
  requestId: '7',
  datasetId: 'sales',
  details: 'NOT_ALLOWED',
};

interface Answer {
  data?: object;
  errors?: { message: string }[];
}
const refusal = (message: string): Answer => ({ errors: [{ message }] });

let roles: Role[];
let datasets: Dataset[];
/** What the server answers, by the name of the query or change. */
let answers: Record<string, (variables: { after?: string }) => Answer | Promise<Answer>>;
let requests: AccessRequest[];
const sent = vi.fn();

beforeEach(() => {
  requests = [];
  roles = ['requester', 'data_owner', 'admin'];
  datasets = [
    dataset('sales'),
    dataset('shifts', { classification: 'Restricted' }),
    dataset('stores', { hasAccess: true }),
  ];
  answers = {
    me: () => ({ data: { me: { email: 'me@example.com', roles } } }),
    datasets: () => ({ data: { datasets: { items: datasets, nextCursor: null } } }),
    requests: () => ({ data: { requests: { items: requests, nextCursor: null } } }),
    auditLog: () => ({ data: { auditLog: { items: [ENTRY], nextCursor: null } } }),
    requestAccess: () => ({ data: { requestAccess: { id: '8' } } }),
  };
  sent.mockReset();
  window.scrollTo = vi.fn();
  vi.stubGlobal('fetch', async (_url: string, options: { body: string }) => {
    const { query, variables } = JSON.parse(options.body) as { query: string; variables: { after?: string } };
    const name = /\{\s*(\w+)/.exec(query)?.[1] ?? '';
    if (query.startsWith('mutation')) sent(name, variables);
    return Response.json(await answers[name](variables));
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = (address: string) =>
  render(
    <MemoryRouter initialEntries={[address]}>
      <App />
    </MemoryRouter>
  );
const table = (name: string) => screen.findByRole('table', { name });

group('navigation', () => {
  test.each([
    ['/', 'Data catalog'],
    ['/datasets/shifts', 'shifts'],
    ['/requests', 'Requests'],
    ['/audit', 'Audit log'],
    ['/nothing/here', 'Page not found'],
  ])('%s opens directly', async (address, heading) => {
    open(address);
    expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeVisible();
    await waitFor(() => expect(document.title).toBe(`${heading} | StorePulse`));
  });

  test('moves focus to the new page, using only the keyboard', async () => {
    const user = userEvent.setup();
    open('/');
    await screen.findByText('Signed in as me@example.com');
    screen.getByRole('link', { name: 'Requests' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('heading', { level: 1, name: 'Requests' })).toHaveFocus();
    expect(screen.getByRole('link', { name: 'Requests' })).toHaveAttribute('aria-current', 'page');
  });

  test('shows the audit log link only to admins', async () => {
    roles = ['requester', 'data_owner'];
    open('/');
    await screen.findByText('Signed in as me@example.com');
    expect(screen.queryByRole('link', { name: 'Audit log' })).not.toBeInTheDocument();
    cleanup();
    roles = ['admin'];
    open('/');
    expect(await screen.findByRole('link', { name: 'Audit log' })).toBeVisible();
  });

  test('tells someone with no role what to do', async () => {
    roles = [];
    open('/');
    expect(await screen.findByText(/Ask an admin to add you/)).toBeVisible();
  });
});

group('catalog', () => {
  const names = () =>
    within(screen.getByRole('table'))
      .queryAllByRole('rowheader')
      .map((cell) => cell.textContent);

  test('shows the classification, owner and access of each dataset', async () => {
    open('/');
    const row = (await screen.findByRole('rowheader', { name: 'shifts' })).closest('tr')!;
    const cells = within(row)
      .getAllByRole('cell')
      .map((cell) => cell.textContent);
    expect(cells).toEqual(['About shifts', 'Restricted', 'owner@example.com', 'No access']);
  });

  test('can be searched and filtered', async () => {
    const user = userEvent.setup();
    open('/');
    await screen.findByText('Showing 3 of 3 datasets');
    await user.type(screen.getByLabelText('Search'), 'ABOUT s');
    await user.selectOptions(screen.getByLabelText('Classification'), 'Internal');
    expect(names()).toEqual(['sales', 'stores']);
    await user.selectOptions(screen.getByLabelText('Your access'), 'You have access');
    expect(names()).toEqual(['stores']);
    expect(screen.getByText('Showing 1 of 3 datasets')).toBeVisible();
    await user.type(screen.getByLabelText('Search'), ' nothing');
    expect(screen.getByText('No datasets match. Try a different search.')).toBeVisible();
  });

  test('searches every page of datasets', async () => {
    answers.datasets = ({ after }) => ({
      data: { datasets: { items: [dataset(after ? 'second' : 'first')], nextCursor: after ? null : 'first' } },
    });
    open('/');
    expect(await screen.findByText('Showing 2 of 2 datasets')).toBeVisible();
  });

  test('has an empty state', async () => {
    datasets = [];
    open('/');
    expect(await screen.findByText('There are no datasets yet.')).toBeVisible();
  });
});

group('dataset details', () => {
  test('the request form can be filled in and sent with the keyboard alone', async () => {
    const user = userEvent.setup();
    answers.requestAccess = () => {
      requests = [{ ...REQUEST, isMine: true, allowedActions: [] }];
      return { data: { requestAccess: { id: '7' } } };
    };
    open('/datasets/sales');
    (await screen.findByLabelText('Reason (required)')).focus();
    await user.keyboard('Monthly report');
    await user.tab();
    await user.keyboard('{Enter}');

    expect(await screen.findByText('Asked for access to sales.')).toHaveFocus();
    expect(sent).toHaveBeenCalledWith('requestAccess', { datasetId: 'sales', reason: 'Monthly report' });
    // The open request replaces the form.
    expect(await screen.findByText(/Waiting for owner@example.com to decide/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Request access' })).not.toBeInTheDocument();
  });

  test('says what is missing, and sends nothing', async () => {
    open('/datasets/sales');
    await userEvent.click(await screen.findByRole('button', { name: 'Request access' }));
    expect(screen.getByText('Error: Give a reason.')).toBeVisible();
    expect(sent).not.toHaveBeenCalled();
  });

  test('keeps what was typed if the request is refused', async () => {
    answers.requestAccess = () => refusal('You already have an open request for this dataset.');
    open('/datasets/sales');
    await userEvent.type(await screen.findByLabelText('Reason (required)'), 'Report');
    await userEvent.click(screen.getByRole('button', { name: 'Request access' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('already have an open request');
    expect(screen.getByLabelText('Reason (required)')).toHaveValue('Report');
  });

  test('offers the form again after a rejection', async () => {
    requests = [{ ...REQUEST, isMine: true, decision: 'rejected', allowedActions: [] }];
    open('/datasets/sales');
    expect(await screen.findByText(/No access was given/)).toBeVisible();
    expect(screen.getByLabelText('Reason (required)')).toBeVisible();
  });

  test.each<[string, Role[], string, RegExp]>([
    ['someone who has access', ['requester'], 'stores', /You can already read this dataset/],
    ['someone who cannot request', ['data_owner'], 'sales', /Only people with the requester role/],
  ])('explains why there is no form for %s', async (_who, theirRoles, id, text) => {
    roles = theirRoles;
    open(`/datasets/${id}`);
    expect(await screen.findByText(text)).toBeVisible();
    expect(screen.queryByLabelText('Reason (required)')).not.toBeInTheDocument();
  });

  test('says when there is no such dataset', async () => {
    open('/datasets/nope');
    expect(await screen.findByRole('heading', { level: 1, name: 'Dataset not found' })).toBeVisible();
    expect(screen.getByText(/There is no dataset called “nope”/)).toBeVisible();
  });
});

group('request queue', () => {
  test('approving reports a failed grant honestly', async () => {
    requests = [REQUEST];
    answers.approve = () => ({
      data: { approve: { ...APPROVED, recordedAccessState: 'failed', accessErrorCode: 'NOT_ALLOWED' } },
    });
    open('/requests');
    await userEvent.click(await screen.findByRole('button', { name: 'Approve requester@example.com, sales' }));
    expect(await screen.findByText(/is approved, but access was not granted/)).toHaveFocus();
    expect(sent).toHaveBeenCalledWith('approve', { id: '7' });
  });

  test('revoking asks first', async () => {
    requests = [{ ...APPROVED, recordedAccessState: 'granted', allowedActions: ['revoke'] }];
    answers.revoke = () => ({ data: { revoke: { ...APPROVED, recordedAccessState: 'revoked' } } });
    open('/requests');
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
    open('/requests');
    expect(await screen.findByText('You have not asked for access to anything.')).toBeVisible();
    await screen.findByText('Signed in as me@example.com');
    expect(screen.queryByText('Requests you can act on')).not.toBeInTheDocument();
  });

  test('older requests can be loaded', async () => {
    answers.requests = ({ after }) => ({
      data: {
        requests: after
          ? { items: [{ ...REQUEST, id: '1', datasetId: 'shifts' }], nextCursor: null }
          : { items: [REQUEST], nextCursor: '7' },
      },
    });
    open('/requests');
    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }));
    expect(await screen.findByRole('button', { name: 'Approve requester@example.com, shifts' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Approve requester@example.com, sales' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });
});

group('audit log', () => {
  test('shows who did what, and the result', async () => {
    open('/audit');
    const cells = within(await table('Audit log entries'));
    expect(await cells.findByRole('cell', { name: 'admin@example.com' })).toBeVisible();
    expect(cells.getByRole('cell', { name: 'Grant access' })).toBeVisible();
    expect(cells.getByRole('cell', { name: 'Failed' })).toBeVisible();
  });

  test('has an empty state', async () => {
    answers.auditLog = () => ({ data: { auditLog: { items: [], nextCursor: null } } });
    open('/audit');
    expect(await screen.findByText('Nothing has been recorded yet.')).toBeVisible();
  });

  test("shows the server's refusal to anyone else", async () => {
    roles = ['requester'];
    answers.auditLog = () => refusal('You do not have permission to do this.');
    open('/audit');
    expect(await screen.findByRole('alert')).toHaveTextContent('You do not have permission to do this.');
  });
});

group('every page', () => {
  const PAGES = [
    ['/', 'datasets', 'Showing 3 of 3 datasets'],
    ['/datasets/sales', 'datasets', 'Description'],
    ['/requests', 'requests', 'You have not asked for access to anything.'],
    ['/audit', 'auditLog', 'Grant access'],
  ];

  test.each(PAGES)('%s shows that it is loading', async (address, query) => {
    answers[query] = () => new Promise(() => {});
    open(address);
    expect((await screen.findAllByText('Loading...')).length).toBeGreaterThan(0);
  });

  test.each(PAGES)('%s can be tried again after an error', async (address, query, loaded) => {
    const working = answers[query];
    answers[query] = () => refusal('Database is asleep');
    open(address);
    expect(await screen.findByRole('alert')).toHaveTextContent('Database is asleep');
    answers[query] = working;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText(loaded)).toBeVisible();
  });

  test.each([...PAGES, ['/nothing/here', '', 'There is no page at this address.']])(
    '%s has no accessibility problems',
    async (address, _query, loaded) => {
      open(address);
      await screen.findByText(loaded);
      await expectNoAxeProblems();
    }
  );

  test('the requests page has no accessibility problems with requests on it', async () => {
    requests = [
      REQUEST,
      { ...APPROVED, id: '8', isMine: true, recordedAccessState: 'granted', liveAccess: 'settling' },
    ];
    open('/requests');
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
