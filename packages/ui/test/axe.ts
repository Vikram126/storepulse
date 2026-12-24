import axe from 'axe-core';
import { expect } from 'vitest';

/**
 * Fails the test if axe finds an accessibility problem.
 * axe can't check color contrast here, because jsdom doesn't draw the page.
 */
export async function expectNoAxeProblems(element: Element = document.body) {
  const { violations } = await axe.run(element, {
    rules: {
      'color-contrast': { enabled: false },
      // A component on its own is not a page with landmarks.
      region: { enabled: false },
    },
  });
  expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.html).join(', ')}`)).toEqual([]);
}
