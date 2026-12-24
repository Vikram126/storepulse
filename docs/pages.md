# Pages

| Address | Page | Who sees what |
|---|---|---|
| `/` | Catalog | Search and filter every dataset, with its classification, owner and your access |
| `/datasets/:id` | Dataset details | The form to ask for access, or your open request |
| `/requests` | Requests | Your own requests. Data owners and admins also see the ones they can act on |
| `/audit` | Audit log | Admins only |
| `/chat` | Chat | Ask a Genie agent |
| Anything else | Page not found | |

Hiding a link or a form is only for tidiness. The server checks the role for every query and change, as [Database and API](database-and-api.md) describes. Someone who opens `/audit` without being an admin sees the server's refusal.

## How the code is split

In `apps/portal/client/src`:

| Folder | Does |
|---|---|
| `pages` | Lays out what it is given: data, loading, error, and functions to call. It never contacts the server |
| `routes` | Loads the data for each page from the API |
| `requests` | The request form, the queue, and the wording for each status |
| `api` | The API calls. Not named `data`, because `databricks.yml` skips every folder with that name |

A public demo could show the same pages with sample data by replacing `routes` and leaving `pages` as it is. The chat is not split yet.

## Tables on phones

On a narrow screen each row becomes a stack of labeled lines, so buttons such as Approve are not off to the side. Changing how a table is displayed can make a browser stop treating it as a table, so `packages/ui/src/table.tsx` also states each part's role.

## Checking the pages in a browser

```
pnpm test:e2e
```

This builds the pages and opens them in your installed Chrome. It is not part of the GitHub checks. For each page, at phone and desktop size and in light and dark colors, it checks that:

- the address opens directly and after a refresh
- nothing makes the whole page scroll sideways
- axe finds no accessibility problems

It also checks that Chrome still reports a stacked table as a table, and that a dataset can be found and opened with only the keyboard.

**It does not test live permissions.** The pages, AppKit's web server, the API and the database rules are real. Unity Catalog and sign-in are stand-ins: a list of tables in memory, and headers that the test sends itself. Nothing contacts Databricks. Only the deployed app can show that Databricks enforces access.

axe finds only some accessibility problems. It does not replace trying the pages with a screen reader.
