# StorePulse

StorePulse is a data portal for a fictional coffee chain. You find a dataset, ask for access, and once its owner approves, you ask an AI agent about it in plain English. The agent answers only if you can read every table it uses.

- **What it shows:** access approvals that end in a real database permission, and an AI agent that runs as the person asking, not as the app.
- **Proof:** tested on the deployed app with two accounts. [See the results](#live-test-with-two-users).
- **Built with:** React, TypeScript, GraphQL and PostgreSQL, on Databricks (AppKit, Unity Catalog, Lakebase and Genie).
- **Data:** all of it is synthetic. The company, stores and figures are made up.
- **Live app:** it needs a Databricks sign-in and an invitation, so there is no public demo. You can [run the tests and the component gallery](#run-it) without a Databricks account.

This is a portfolio project, built with [Claude Code](https://claude.com/claude-code). [How it was built and checked](#how-it-was-built-and-checked) explains what that means here.

<!--
SCREENSHOTS GO HERE. This block is hidden on GitHub.
To show it: add the images to docs/images, check that no email address is visible in them,
then delete the comment markers and these four lines.

## Screenshots

| Catalog | Request and approval |
|---|---|
| ![Catalog page listing the four datasets, with your access to each](docs/images/catalog.png) | ![Requests page with a request waiting for approval](docs/images/requests.png) |

| Chat with an agent | Access refused |
|---|---|
| ![Chat page with a question and its answer](docs/images/chat.png) | ![Chat page naming the missing datasets](docs/images/chat-refused.png) |
-->

## What you can do in it

| Role | Can |
|---|---|
| Requester | Search the catalog, ask for access with a reason, and chat with the agents they have the data for |
| Data owner | Approve or reject requests for their datasets, retry a failed grant, and see requests by week |
| Admin | Do the same for every dataset, revoke access, and read the audit log |

Nobody can approve or reject their own request, not even an admin.

There are two agents, because Genie requires access to every table attached to an agent, even if a question uses only some of them.

| Agent | Tables it needs |
|---|---|
| Store Performance | `stores`, `sales`, `inventory` |
| Labor and Staffing | `stores`, `sales`, `shifts` (restricted, because it contains labor cost) |

## Architecture

```mermaid
flowchart LR
  person([Person]) -->|Databricks sign-in| pages

  subgraph app [Databricks App]
    pages[React pages] -->|GraphQL and chat| server[AppKit server<br/>checks the role]
  end

  server -->|as the app| db[(Lakebase PostgreSQL<br/>requests, roles, audit log)]
  server -->|as the signed-in person<br/>check, grant, revoke| uc[Unity Catalog<br/>permissions on four tables]
  server -->|as the signed-in person<br/>questions| genie[Two Genie agents]
  genie -->|as the signed-in person| uc
```

The app has its own database, but no access to the coffee chain's tables or to the agents. It can't read that data by itself, even by mistake.

| Folder | Holds |
|---|---|
| `apps/portal` | The app: React pages, server, database migrations and browser tests |
| `apps/gallery` | A static page showing every shared component, with no Databricks connection |
| `packages/ui` | The shared components: button, table, form field, status badge and dialog |
| `data` | SQL that creates and checks the synthetic tables |
| `genie` | The two agents' configuration, and the script that creates or updates them |
| `docs` | The details behind this page |

## How permissions work

1. Someone asks for a dataset and gives a reason.
2. The dataset's owner, or an admin, approves or rejects it.
3. The server saves the decision, then runs `GRANT SELECT` in Unity Catalog **as the approver**. If they don't have the right to grant in Databricks, the grant fails, even though the portal calls them the owner.
4. The decision and the access are tracked separately, so "approved" never looks like "has access". A failed grant is shown as failed and can be retried.
5. Before every chat call, the server checks that the person can read all of the agent's tables. If not, the page names the missing ones. Genie then runs as that person, so Unity Catalog checks again.
6. Each of these steps writes a row to an audit log. The app can add rows, but not change or delete them.

Hiding a button is not security here: the server checks the role for every query and change. Only Databricks' own headers say who someone is, never the request body.

More in [Database and API](docs/database-and-api.md), including why the app needs the broad `sql` permission and what limits it.

## Live test with two users

Run on the deployed app on December 23, 2026 (US time). One account owned the data. The other was an ordinary user whose table access was changed one round at a time.

| Round | Tables the second user could read | Store Performance | Labor and Staffing |
|---|---|---|---|
| 1 | None, and no access to the app or agents | Refused | Refused |
| 2 | None | Refused | Refused |
| 3 | `stores`, `sales` | Refused | Refused |
| 4 | `stores`, `sales`, `inventory` | **Works** | Refused |
| 5 | All four | **Works** | **Works** |
| 6 | `shifts` revoked | **Works** | Refused |
| 7 | Everything revoked | Refused | Refused |

"Works" means that the figures matched SQL written separately. Databricks' query history shows those queries running as the second user.

Later tests went through the portal itself:

- **Request to answer:** the second user was blocked, asked for three tables, was approved, and got the right answer. After one table was revoked, a new question and their saved chat were both blocked.
- **An approver without the rights:** the second user was made an owner in the portal only, and approved a request. The grant failed, as it should, and nobody gained access.

**What did not go perfectly:** in round 6, a saved chat still opened and showed old figures. The portal now blocks saved chats, but [one way around it remains](#known-limits). In round 7, the app itself stayed open for between 3 minutes 23 seconds and 4 minutes 43 seconds after access to it was removed.

Every question, time and query ID is in the [permissions test](docs/permissions-test.md).

## How it was built and checked

I planned each stage with Claude, approved the plans, ran the live tests with two accounts, and decided what to merge. Claude Code wrote most of the code. It followed the rules in [CLAUDE.md](CLAUDE.md). Each part from Stage 4 on was a pull request. No second person has reviewed the code.

| Check | Result | What it can't show |
|---|---|---|
| Unit and component tests | 351 pass: 314 in the portal, 34 in the components, 3 in the gallery | Databricks is replaced by stand-ins |
| Browser tests in Chrome | 32 pass, including request, approve and ask with only the keyboard | Databricks is replaced by stand-ins |
| Accessibility | axe found no problems on the pages tested. Lighthouse accessibility was 100 on the six pages measured | No screen reader was tried |
| Live permission tests | Described above | Two people acting on one request at the same moment |

The test counts are from December 24, 2026, and the Lighthouse scores from December 23.

GitHub Actions runs the format check, lint, type check, unit tests and both builds on every pull request. The browser tests run only on a laptop for now. All page scores, including performance, are in [Page checks](docs/page-checks.md). They were measured on a laptop, not on the deployed app.

## Known limits

- **Old answers outside the portal:** Genie keeps saved chats. After losing a table, someone the agent is still shared with can open their old chat on the Databricks website and read its old answers. New questions are refused. An admin must also remove their access to the agent.
- **Some access is given by hand:** an admin must share the app and the agents with each person, and let them use the catalog and schema. The portal handles only access to tables.
- **Revoking covers direct access only:** access that someone has through a group, or as an owner, stays.
- **A broad permission:** the app asks people for the `sql` scope, because Databricks has no narrower one that allows grants. The server can build only two statements, but Databricks does not enforce that limit.
- **Dependencies:** some packages have published security advisories. Most come with AppKit, whose version is pinned.
- **Free hosting:** the app stops 24 hours after each start or deploy. The database sleeps when idle, so the first page can be slow.
- **Accuracy is not measured yet:** the agents gave the right figures in the live tests, but that was only a few questions.

## Next steps

- [ ] Accuracy benchmark for the two agents, with separately written SQL as the answer key
- [ ] Automatic deploys from GitHub when a change is merged
- [ ] Demo video

## Run it

### Without Databricks

You need Node.js 22.16 or newer, pnpm 11, and Chrome for the browser tests.

```bash
pnpm install
pnpm test          # unit and component tests
pnpm test:e2e      # the portal in Chrome, with stand-ins for Databricks
pnpm dev:gallery   # the shared components, on a local page
```

### On your own Databricks workspace

This was built on Databricks Free Edition, which needs no credit card. These are the steps used here. They have not been repeated from scratch on a second workspace.

1. Install the [Databricks CLI](https://docs.databricks.com/aws/en/dev-tools/cli/install) and sign in. The scripts expect a profile named `storepulse`.

   ```bash
   databricks auth login --host https://YOUR-WORKSPACE-URL --profile storepulse
   ```

2. Replace the values that belong to my workspace:
   - `databricks.yml`: the workspace address
   - `app.yaml` and `genie/deploy.mjs`: the SQL warehouse ID
   - `genie/agents.json`: replace the contents with `{}`, so that new agents are created
3. In the workspace, create the folder `/Workspace/StorePulse` and let only admins open it. Agents inherit access from their folder.
4. Create the tables and the agents. Then copy the two IDs from `genie/agents.json` into `app.yaml`.

   ```bash
   node data/run.mjs data/01_schema.sql data/02_load.sql data/03_checks.sql
   node genie/deploy.mjs
   ```

5. Create the database, then deploy the app.

   ```bash
   databricks postgres create-project storepulse --profile storepulse
   pnpm --filter @storepulse/portal run db:migrate
   databricks bundle deploy --profile storepulse
   pnpm --filter @storepulse/portal run db:grant-app
   ```

6. Add the first people and datasets. This shows its plan. Run it again with `--apply` to save it.

   ```bash
   pnpm --filter @storepulse/portal run db:setup --requester someone@example.com
   ```

7. Share the app and the agents with each person, and give them `USE CATALOG` and `USE SCHEMA`. The [permissions test](docs/permissions-test.md) has the exact commands.

After every deploy, check that `databricks apps get storepulse --profile storepulse` still lists `genie`, `catalog.tables:read` and `sql` under `user_api_scopes`.

## More detail

- [Pages](docs/pages.md): what each page shows and how the code is split
- [Database and API](docs/database-and-api.md): tables, roles, grants, errors and limits
- [Permissions test](docs/permissions-test.md): the full record of the live tests
- [Page checks](docs/page-checks.md): accessibility and Lighthouse results
- [Genie examples](docs/genie-examples.md): the example questions and SQL given to the agents

## License

[Apache License 2.0](LICENSE). The portal started from the Databricks [AppKit](https://github.com/databricks/appkit) template, which has the same license. [NOTICE](NOTICE) gives credit and lists what was changed. This project is not affiliated with Databricks.
