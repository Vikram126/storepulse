# StorePulse

An internal data portal for a fictional coffee chain. People search a data catalog, request access to a dataset, get approved, then ask a Genie agent about it in plain English. There are two agents, and a person can use one only when they are approved for all of its tables.

This is a portfolio project. Prefer simple, readable code over clever code.

## How to work with me
- Do one stage at a time from the build plan. Stop at the end of each stage and wait for me.
- Before coding a stage, list the files you will add or change and why, in a few lines.
- At the end of a stage: run the tests, show the result, and explain the main design choice in plain English.
- If a stage's check fails, fix it before moving on. Never weaken a test to make it pass.
- Commit in small steps with clear messages. Ask before pushing, deploying, or creating anything that costs money.
- If the docs and this file disagree, trust the installed version's docs and tell me.

## Stack
- pnpm workspaces with Turborepo
- React and TypeScript (strict) in the client
- Databricks AppKit on Node.js for the server (Express underneath)
- GraphQL for catalog, requests, approvals, audit log and usage
- Lakebase (Databricks-hosted PostgreSQL) for app data: users, roles, requests, audit log. Use the AppKit Lakebase plugin.
- Unity Catalog for the datasets and their permissions
- Genie for natural-language questions
- Vitest and React Testing Library. Playwright for one end-to-end test.
- GitHub Actions, deploying with Databricks bundles

## Layout
- `apps/portal`: AppKit app (client and server)
- `apps/gallery`: static site showing every shared component, with no Databricks connection
- `packages/ui`: shared components (button, table, form field, status badge, dialog)
- `packages/eval`: Genie benchmark questions, correct SQL and results
- `data`: scripts that create the synthetic tables
- `genie`: configuration of the two Genie agents, and the script that creates or updates them
- `docs`: architecture, decisions, runbook

## Cost: this project must stay at $0
- It runs on Databricks Free Edition. Never suggest or create anything that needs a credit card or a paid plan.
- Limits: 3 apps, 1 Lakebase project, 1 small SQL warehouse, 5 job tasks at once. Apps stop 24 hours after a start or deploy.
- Going over the daily quota stops compute for the rest of the day. Keep queries small and avoid loops that call Genie or the warehouse.
- Outbound internet access is restricted. Do not add outside databases or APIs.
- There is no account console. Use workspace settings.

## Databricks rules
- Use the installed Databricks agent skills. Before calling an AppKit API, run `npx @databricks/appkit docs` and use the real signature.
- Do not change the AppKit versions that `databricks apps init` sets.
- Register custom routes inside `onPluginsReady` with `appkit.server.extend()`.
- Genie must run as the signed-in user. Never call it as the app's service principal.
- `databricks.yml` must list `genie` under `user_api_scopes`. Adding a resource can silently drop scopes, so check after every deploy.
- Permission checks only count on the deployed app. Local development imitates the user's identity but not scopes or consent.

## Genie agents
| Agent | Tables |
|---|---|
| Store Performance | `stores`, `sales`, `inventory` |
| Labor and Staffing | `stores`, `sales`, `shifts` (restricted) |

- Genie requires SELECT on every table attached to an agent, even if a question uses only some of them. That is why there are two agents.
- The portal shows an agent as available only when the user has access to all of its tables. Otherwise it names the missing tables and lets the user request them.
- Work out availability on the server, from the user's current Unity Catalog access. It is there to help the user. Unity Catalog is what enforces access.
- Change agents by editing `genie/` and running `node genie/deploy.mjs`, not on the website, so the repo stays correct.
- Keep the agents in `/Workspace/StorePulse`, which only admins can access. Agents inherit access from their folder, and every user can manage anything in `/Shared`.
- Never add the Stage 7 benchmark questions, or reworded copies of them, to an agent's examples or instructions. That would make the score meaningless.

## Permission flow
1. A requester asks for a dataset and gives a reason.
2. The data owner approves or rejects. People cannot approve their own requests.
3. On approval, save the decision, then grant SELECT in Unity Catalog. Track access separately from the decision: not started, granted, failed or revoked.
4. If the grant fails, show it as failed and allow a retry. Never show access as active until the grant succeeds.
5. Admins can revoke access.
6. Every step writes an audit row: who, what, when, result.

## Security rules
- Check the role on the server in every GraphQL resolver. Hiding a button is not security.
- Take the user's identity from the Databricks request headers, never from the request body.
- Use parameterized SQL only. For GRANT and REVOKE, accept only dataset names already in the catalog table.
- Never log access tokens. Never commit secrets. `.env` stays in `.gitignore`.
- I will type secrets into the terminal or website myself. Do not ask me to paste them into chat.

## Data and branding
- Synthetic data only. Databricks may train on Free Edition data, so never upload anything personal. No real company names, logos, colors or figures.

## Quality bar
- Every page works with a keyboard alone, has visible focus, and labels its form fields.
- Every page has loading, empty and error states.
- Lakebase scales to zero when idle, so the first connection can be slow or fail. Retry with a short delay.
- Do not write numbers in the README that were not measured.
