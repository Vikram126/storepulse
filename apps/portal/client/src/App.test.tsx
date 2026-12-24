// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe as group, expect, test, vi } from 'vitest';
import { expectNoAxeProblems } from '../../../../packages/ui/test/axe.ts';
import App from './App.tsx';
import type { AccessRequest, Agent, AuditEntry, Dataset, Role, WeekCount } from './api/queries.ts';
import { describe } from './requests/status.ts';

// Genie itself is not tested here: only what the page does around it.
const genie = vi.hoisted(() => ({ ask: vi.fn<(question: string) => string>(), opened: vi.fn() }));
vi.mock('@databricks/appkit-ui/react', () => ({
  useGenieChat({ alias }: { alias: string }) {
    const [messages, setMessages] = useState<string[]>([]);
    const [error, setError] = useState<string | null>(null);
    useState(() => void genie.opened(alias));
    const sendMessage = (question: string) => {
      setMessages([...messages, question]);
      setError(genie.ask(question) || null);
    };
    return { messages, status: error ? 'error' : 'idle', error, sendMessage, reset: () => setMessages([]) };
  },
  GenieChatMessageList: ({ messages }: { messages: string[] }) => <p>{messages.join()}</p>,
}));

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

const STORES: Agent = {
  id: 'store-performance',
  name: 'Store Performance',
  description: 'Sales and stock',
  canUse: true,
  missingDatasets: [],
};
const LABOR: Agent = {
  id: 'labor-and-staffing',
  name: 'Labor and Staffing',
  description: 'Hours and staff',
  canUse: false,
  missingDatasets: [{ id: 'sales' }, { id: 'shifts' }],
};
const WEEKS: WeekCount[] = [
  { weekStart: '2026-12-14', pending: 0, approved: 0, rejected: 0 },
  { weekStart: '2026-12-21', pending: 1, approved: 3, rejected: 2 },
];

interface Answer {
  data?: object;
  errors?: { message: string }[];
}
const refusal = (message: string): Answer => ({ errors: [{ message }] });

let roles: Role[];
let datasets: Dataset[];
let agents: Agent[];
let weeks: WeekCount[];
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
  agents = [LABOR, STORES];
  weeks = WEEKS;
  genie.ask.mockReset().mockReturnValue('');
  genie.opened.mockReset();
  answers = {
    me: () => ({ data: { me: { email: 'me@example.com', roles } } }),
    datasets: () => ({ data: { datasets: { items: datasets, nextCursor: null } } }),
    requests: () => ({ data: { requests: { items: requests, nextCursor: null } } }),
    agents: () => ({ data: { agents: { items: agents, nextCursor: null } } }),
    requestCounts: () => ({ data: { requestCounts: weeks } }),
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
    ['/chat', 'Chat'],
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

group('requests by week', () => {
  test('the table has the same numbers as the chart', async () => {
    open('/requests');
    const row = await within(await table('Requests by week and decision')).findByRole('row', { name: /Dec 21|21 Dec/ });
    expect([...row.querySelectorAll('td')].map((cell) => cell.textContent)).toEqual(['1', '3', '2', '6']);
    // The picture is hidden from screen readers, so nothing is read out twice.
    expect(screen.getByTestId('requests-chart')).toHaveAttribute('aria-hidden', 'true');
  });

  test('says so when there were no requests, and draws no chart', async () => {
    weeks = WEEKS.slice(0, 1);
    open('/requests');
    expect(await screen.findByText('No requests in the last 1 weeks.')).toBeVisible();
    expect(screen.queryByTestId('requests-chart')).not.toBeInTheDocument();
  });

  test('is not asked for by someone who only requests', async () => {
    roles = ['requester'];
    answers.requestCounts = vi.fn(answers.requestCounts);
    open('/requests');
    await screen.findByText('Signed in as me@example.com');
    await screen.findByText('You have not asked for access to anything.');
    expect(screen.queryByText('Requests by week')).not.toBeInTheDocument();
    expect(answers.requestCounts).not.toHaveBeenCalled();
  });

  test('can be tried again after an error, while the requests still show', async () => {
    answers.requestCounts = () => refusal('Could not count');
    open('/requests');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not count');
    expect(screen.getByText('You have not asked for access to anything.')).toBeVisible();
    answers.requestCounts = () => ({ data: { requestCounts: WEEKS } });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('requests-chart')).toBeInTheDocument();
  });
});

group('chat', () => {
  const question = () => screen.findByLabelText('Your question');

  test('opens the agent I can use, and names what is missing for the other', async () => {
    open('/chat');
    expect(await question()).toBeVisible();
    expect(genie.opened.mock.calls).toEqual([['store-performance']]);
    const labor = within(screen.getByRole('heading', { name: 'Labor and Staffing' }).closest('li')!);
    expect(labor.queryByRole('button')).not.toBeInTheDocument();
    const links = labor.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]);
    expect(links).toEqual([
      ['sales', '/datasets/sales'],
      ['shifts', '/datasets/shifts'],
    ]);
  });

  test.each(['/chat', '/chat?agent=store-performance'])('%s does not open Genie without access', async (address) => {
    agents = [LABOR, { ...STORES, canUse: false, missingDatasets: [{ id: 'inventory' }] }];
    open(address);
    expect(await screen.findByRole('link', { name: 'inventory' })).toBeVisible();
    expect(screen.queryByLabelText('Your question')).not.toBeInTheDocument();
    expect(genie.opened).not.toHaveBeenCalled();
  });

  test('a question can be sent with the keyboard, but not an empty one', async () => {
    const user = userEvent.setup();
    open('/chat');
    (await question()).focus();
    await user.keyboard('{Enter}');
    expect(genie.ask).not.toHaveBeenCalled();
    await user.keyboard('How many stores?{Enter}');
    expect(genie.ask).toHaveBeenCalledWith('How many stores?');
    expect(screen.getByRole('log')).toHaveTextContent('How many stores?');
    expect(await question()).toHaveValue('');
  });

  test('names the missing dataset when access was lost before a question', async () => {
    open('/chat');
    const box = await question();
    agents = [LABOR, { ...STORES, canUse: false, missingDatasets: [{ id: 'inventory' }] }];
    genie.ask.mockReturnValue('HTTP 403');
    await userEvent.type(box, 'How many?{Enter}');
    expect(await screen.findByRole('link', { name: 'inventory' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('You can’t use Store Performance now.');
    expect(screen.queryByLabelText('Your question')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('HTTP');
  });

  test('says to try again when the question failed for another reason', async () => {
    genie.ask.mockReturnValue('HTTP 503');
    open('/chat');
    await userEvent.type(await question(), 'How many?{Enter}');
    expect(await screen.findByText('Error: The agent did not answer. Try again in a moment.')).toBeVisible();
    expect(document.body).not.toHaveTextContent('HTTP');
  });

  test("shows Genie's own error", async () => {
    genie.ask.mockReturnValue('Genie request failed');
    open('/chat');
    await userEvent.type(await question(), 'How many?{Enter}');
    expect(await screen.findByText('Error: Genie request failed')).toBeVisible();
  });

  test('checks access again when the person returns to the tab', async () => {
    agents = [LABOR];
    open('/chat');
    await screen.findByRole('link', { name: 'shifts' });
    agents = [{ ...LABOR, canUse: true, missingDatasets: [] }];
    document.dispatchEvent(new Event('visibilitychange'));
    expect(await question()).toBeVisible();
  });

  test('starts a new chat when the agent changes', async () => {
    agents = [{ ...LABOR, canUse: true, missingDatasets: [] }, STORES];
    open('/chat?agent=store-performance');
    await userEvent.type(await question(), 'How many?{Enter}');
    await userEvent.click(screen.getByRole('button', { name: 'Chat with Labor and Staffing' }));
    expect(await screen.findByRole('heading', { level: 2, name: 'Labor and Staffing' })).toBeVisible();
    expect(screen.queryByText('How many?')).not.toBeInTheDocument();
    expect(genie.opened.mock.calls).toEqual([['store-performance'], ['labor-and-staffing']]);
  });

  test('has an empty state', async () => {
    agents = [];
    open('/chat');
    expect(await screen.findByText('There are no agents yet.')).toBeVisible();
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
    ['/chat', 'agents', 'Your question'],
  ];

  test.each(PAGES)('%s shows that it is loading', async (address, query) => {
    answers[query] = () => new Promise(() => {});
    open(address);
    expect((await screen.findAllByText(/^(Loading|Checking which agents you can use)\.\.\.$/)).length).toBeGreaterThan(
      0
    );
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
