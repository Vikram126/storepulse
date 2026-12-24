# Pages

| Address | Page | Who sees what |
|---|---|---|
| `/` | Catalog | Search and filter every dataset, with its classification, owner and your access |
| `/datasets/:id` | Dataset details | The form to ask for access, or your open request |
| `/requests` | Requests | Your own requests. Data owners and admins also see the ones they can act on, and a chart of requests by week |
| `/audit` | Audit log | Admins only |
| `/chat` | Chat | Which agents you can use, the datasets missing for the others, and a chat with a Genie agent |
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

A public demo could show the same pages with sample data by replacing `routes` and leaving `pages` as it is. The chat is split the same way: `pages/Conversation.tsx` lays it out, and `routes/GenieConversation.tsx` talks to Genie.

## Chat

The page asks the server which agents you can use before it opens a chat. For an agent you can't use, it names each missing dataset, with a link to its request form. It checks again:

- when a question fails, in case you lost access
- when you return to the browser tab, in case a request was approved
- when you press **Check access again**

This only decides what to show. The server makes its own check before every Genie call, whatever the page shows.

When the server refuses a question, AppKit passes the page only a code such as "HTTP 403", not the server's message. That is why the page checks again instead of showing the code. One thing is lost: if the server could not check access, its message has a reference number for the log, and the page can't show it.

## Requests by week

The chart covers the last 8 weeks, starting on Mondays in UTC. A request counts in the week it was made, under what was decided. "Approved" is the decision. It does not mean that access works.

Data owners see requests for their datasets, and admins see all. The table under the chart has the same numbers, and screen readers get only the table. The colors were checked for contrast and color blindness in light and dark.

## Tables on phones

On a narrow screen each row becomes a stack of labeled lines, so buttons such as Approve are not off to the side. Changing how a table is displayed can make a browser stop treating it as a table, so `packages/ui/src/table.tsx` also states each part's role.

## Checking the pages in a browser

```
pnpm test:e2e
```

This builds the pages and opens them in your installed Chrome. It is not part of the GitHub checks yet. For each page, at phone and desktop size and in light and dark colors, it checks that:

- the address opens directly and after a refresh
- nothing makes the whole page scroll sideways
- axe finds no accessibility problems

It also checks that Chrome still reports a stacked table as a table, and that a dataset can be found and opened with only the keyboard.

One test follows the whole journey with only the keyboard. One person asks for a dataset, its owner approves, and the first person then asks the agent a question. Before the approval, it checks that the server refuses the question.

**It does not test live permissions.** The pages, AppKit's web server, the API and the database rules are real. Unity Catalog, Genie and sign-in are stand-ins: a list of tables in memory, a made-up answer, and headers that the test sends itself. Nothing contacts Databricks. Only the deployed app can show that Databricks enforces access.

The measured results are in [Page checks](page-checks.md). axe finds only some accessibility problems. It does not replace trying the pages with a screen reader.

## Checking the build before a deploy

```
pnpm check:deploy-build
```

This copies only the files that would be uploaded, installs the packages from scratch and builds. It then checks the types without the packages that pnpm shares behind the scenes, because one was missing on Databricks. It needs the `storepulse` profile, to ask which files would be uploaded, but uploads nothing.

It fails on both versions that failed to deploy in Stage 6, with the same errors. It runs on your own system and Node version, so it can't find every problem.
