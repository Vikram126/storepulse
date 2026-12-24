import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { ANSWER } from './fake-genie';
import { PEOPLE } from './people';

/** Presses Tab until the element has focus, as a person without a mouse would. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible();
  for (let presses = 0; presses < 60; presses++) {
    if ((await target.and(page.locator(':focus')).count()) > 0) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Tab never reached ${target.toString()}`);
}

async function press(page: Page, target: Locator) {
  await tabTo(page, target);
  await page.keyboard.press('Enter');
}

/**
 * The whole journey, using only the keyboard. Unity Catalog, Genie and sign-in are stand-ins,
 * so this tests the portal's own steps. It says nothing about live permissions.
 */
test('request a dataset, get it approved, then ask the agent', async ({ browser }) => {
  const requesterContext = await browser.newContext({ extraHTTPHeaders: PEOPLE.requester });
  const requester = await requesterContext.newPage();
  const ownerContext = await browser.newContext({ extraHTTPHeaders: PEOPLE.owner });
  const owner = await ownerContext.newPage();

  // The agent needs one more dataset, and the server refuses to answer until then.
  const askServer = () =>
    requester.request.post('/api/genie/store-performance/messages', { data: { content: 'Which cities have stores?' } });
  await requester.goto('/chat');
  await expect(requester.getByLabel('Your question')).toBeHidden();
  expect((await askServer()).status()).toBe(403);

  // Request.
  await press(requester, requester.getByRole('link', { name: 'inventory' }));
  await tabTo(requester, requester.getByLabel('Reason (required)'));
  await requester.keyboard.type('Plan deliveries');
  await press(requester, requester.getByRole('button', { name: 'Request access' }));
  await expect(requester.getByText('Asked for access to inventory.')).toBeFocused();
  expect((await askServer()).status()).toBe(403);

  // Approve.
  await owner.goto('/requests');
  await press(owner, owner.getByRole('button', { name: 'Approve requester@example.com, inventory' }));
  await expect(owner.getByRole('button', { name: 'Approve requester@example.com, inventory' })).toBeHidden();

  // Ask.
  await press(requester, requester.getByRole('link', { name: 'Chat', exact: true }));
  await tabTo(requester, requester.getByLabel('Your question'));
  await requester.keyboard.type('Which cities have stores?');
  await requester.keyboard.press('Enter');
  const conversation = requester.getByRole('log');
  await expect(conversation.getByText('Which cities have stores?')).toBeVisible();
  await expect(conversation.getByText(ANSWER)).toBeVisible();

  const { violations } = await new AxeBuilder({ page: requester }).analyze();
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join('\n')}`)).toEqual([]);

  await requesterContext.close();
  await ownerContext.close();
});
