import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { PEOPLE } from './people';

const SIZES = { phone: { width: 375, height: 812 }, desktop: { width: 1280, height: 800 } };

// Each page, who opens it, its heading, and text that shows it has finished loading.
const PAGES = [
  ['/', 'requester', 'Data catalog', 'Showing 4 of 4 datasets'],
  ['/datasets/shifts', 'requester', 'shifts', 'Reason (required)'],
  ['/datasets/sales', 'requester', 'sales', 'You can read this dataset now.'],
  ['/datasets/nope', 'requester', 'Dataset not found', 'There is no dataset called'],
  ['/requests', 'requester', 'Requests', 'You can read this dataset now.'],
  ['/requests', 'owner', 'Requests', 'Compare two regions'],
  ['/requests', 'admin', 'Requests', 'Compare two regions'],
  ['/audit', 'admin', 'Audit log', 'NOT_ALLOWED'],
  ['/audit', 'requester', 'Audit log', 'You do not have permission to do this.'],
  ['/chat', 'admin', 'Chat', 'Start a conversation'],
  ['/chat', 'noRole', 'Chat', 'You do not have permission to do this.'],
  ['/chat?agent=labor-and-staffing', 'requester', 'Chat', 'You can’t use Labor and Staffing now.'],
  ['/', 'noRole', 'Data catalog', 'Ask an admin to add you'],
  ['/nothing/here', 'requester', 'Page not found', 'There is no page at this address.'],
] as const;

for (const [size, viewport] of Object.entries(SIZES)) {
  for (const [address, person, heading, loaded] of PAGES) {
    test(`${address} as ${person} on a ${size}`, async ({ browser }) => {
      const context = await browser.newContext({ viewport, extraHTTPHeaders: PEOPLE[person] });
      const page = await context.newPage();

      // Opened directly, then refreshed. Each time in its own color scheme, because changing it
      // on an open page makes axe measure colors that are still halfway through the change.
      for (const colorScheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme });
        if (colorScheme === 'light') await page.goto(address);
        else await page.reload();

        await expect(page.getByRole('heading', { level: 1, name: heading, exact: true })).toBeVisible();
        await expect(page.getByText(loaded).first()).toBeVisible();

        // Nothing makes the whole page scroll sideways.
        const width = await page.evaluate('document.documentElement.scrollWidth');
        expect(width).toBeLessThanOrEqual(viewport.width);

        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join('\n')}`)).toEqual([]);
      }
      await context.close();
    });
  }
}

/** The roles inside the page's tables, as Chrome itself reports them to screen readers. */
async function rolesInTables(page: Page) {
  const session = await page.context().newCDPSession(page);
  const { nodes } = await session.send('Accessibility.getFullAXTree');
  const count: Record<string, number> = {};
  for (const { role, ignored } of nodes) {
    if (!ignored && role) count[String(role.value)] = (count[String(role.value)] ?? 0) + 1;
  }
  const { table = 0, row = 0, columnheader = 0, rowheader = 0, cell = 0 } = count;
  return { table, row, columnheader, rowheader, cell };
}

test('stacked rows on a phone are still a table to screen readers', async ({ browser }) => {
  const context = await browser.newContext({ viewport: SIZES.phone, extraHTTPHeaders: PEOPLE.requester });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByText('Showing 4 of 4 datasets')).toBeVisible();

  // The rows really are stacked: the owner is below the dataset's name, not beside it.
  const row = page.getByRole('row').filter({ hasText: 'Restricted' });
  const name = await row.getByRole('rowheader').boundingBox();
  const owner = await row.getByRole('cell', { name: 'other-owner@example.com' }).boundingBox();
  expect(owner!.y).toBeGreaterThan(name!.y);
  expect(owner!.x).toBe(name!.x);

  // One heading row and four datasets, with five columns.
  const onPhone = await rolesInTables(page);
  expect(onPhone).toEqual({ table: 1, row: 5, columnheader: 5, rowheader: 4, cell: 16 });
  await page.setViewportSize(SIZES.desktop);
  expect(await rolesInTables(page)).toEqual(onPhone);
  await context.close();
});

test('the pages can be reached with only the keyboard', async ({ browser }) => {
  const context = await browser.newContext({ extraHTTPHeaders: PEOPLE.requester });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByText('Showing 4 of 4 datasets')).toBeVisible();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to the page' })).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Search')).toBeFocused();
  await page.keyboard.type('shifts');
  // Two filters, the table, then the dataset's link.
  for (let i = 0; i < 4; i++) await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'shifts' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'shifts' })).toBeFocused();
  await context.close();
});

test('pointing at any week in the chart shows its numbers and still fits on a phone', async ({ browser }) => {
  const context = await browser.newContext({ viewport: SIZES.phone, extraHTTPHeaders: PEOPLE.admin });
  const page = await context.newPage();
  await page.goto('/requests');
  const weeks = page.getByTestId('requests-chart').locator('.group');
  await expect(weeks).toHaveCount(8);
  for (const week of await weeks.all()) {
    await week.hover();
    await expect(week.getByText('Week of')).toBeVisible();
    expect(await page.evaluate('document.documentElement.scrollWidth')).toBe(SIZES.phone.width);
  }
  await context.close();
});
