# Page checks

Measured on December 23, 2026, on the production build, running on a laptop with stand-ins for Databricks. **The deployed app was not measured.** It is slower to answer, so expect lower performance scores there.

## axe

No problems found, with version 4.14.1 of `@axe-core/playwright`. `pnpm test:e2e` runs it on every page in [this list](../apps/portal/e2e/pages.spec.ts), at phone and desktop size, in light and dark colors. It also checks the chat with an answer in it, on a desktop in light colors.

axe finds only some accessibility problems. No screen reader was tried.

## Lighthouse

Version 13.9.1, one run per page, one at a time. Scores are out of 100. Performance changes a little from run to run.

| Page | Opened by | Performance, phone | Performance, desktop | Accessibility | Best practices | SEO |
|---|---|---|---|---|---|---|
| `/` | Requester | 100 | 100 | 100 | 100 | 82 |
| `/datasets/shifts` | Requester | 91 | 100 | 100 | 100 | 82 |
| `/requests` | Data owner | 88 | 93 | 100 | 100 | 82 |
| `/audit` | Admin | 100 | 100 | 100 | 100 | 82 |
| `/chat` | Requester | 92 | 100 | 100 | 100 | 82 |
| `/nothing/here` | Requester | 100 | 100 | 100 | 100 | 82 |

The last three columns were the same on a phone and a desktop.

- **`/requests` is the lowest** partly because its lists push the rest of the page down as they load.
- **SEO** loses points for having no page description and no valid `robots.txt`. Both are for search engines, which can't open a portal behind a sign-in.
- The chat was measured before any question was asked.
- Lighthouse 13 also has an "agentic browsing" score, for how well AI agents can use a site. It was 43 to 50. Nothing was done about it.

Lighthouse is not one of the project's packages. It was run once, from outside the repository.
