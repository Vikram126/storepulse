# Database and API

The portal keeps its own records in Lakebase (PostgreSQL) and manages them through a GraphQL API. The coffee chain's data stays in Unity Catalog. The app has no access to it.

## Who runs what

| Work | Runs as | Why |
|---|---|---|
| Reading and changing the portal's database | The app | The database belongs to the portal |
| Checking whether you can read a table | The signed-in user | Only Unity Catalog knows the current answer |
| Granting and revoking access | The signed-in owner or admin | Unity Catalog then decides whether they have the right to |
| Asking a Genie agent | The signed-in user | Unity Catalog then limits the answer to that person's access |

The app asks users for three scopes: `genie`, `catalog.tables:read`, which looks up tables but cannot run SQL, and `sql`, for grants and revokes.

## Tables

All are in the `portal` schema. They are created by the files in `apps/portal/db/migrations`.

| Table | Holds |
|---|---|
| `users`, `user_roles` | People, by Databricks user ID, and their roles: requester, data owner, admin |
| `datasets` | The datasets in the catalog and who owns each one |
| `agents`, `agent_datasets` | The Genie agents and the datasets each one needs |
| `requests` | Each request, its decision and its access state |
| `audit_log` | Who did what, when, and the result |

### Requests

The decision and the access state are separate, so "approved" never looks like "has access".

- **Decision:** pending, approved or rejected
- **Access state:** not started, granted, failed or revoked

The database enforces these rules:

- A person can have one open request per dataset. A request is open while it is pending, or approved and not yet revoked. After a rejection or a completed revoke, they can ask again.
- People cannot decide their own requests.
- Access can only move on from "not started" after an approval.
- If a revoke fails, the state stays "granted" and the error is saved.

An approved request that is still "not started" means the app stopped between the decision and the grant, so it can be tried again.

`access_state` is the portal's own record of what it last did. It is not proof of access. The API calls it `recordedAccessState`, and uses live Unity Catalog access for `hasAccess`, `canUse` and `missingDatasets`.

### What the app can change

| Table | The app can |
|---|---|
| `requests` | Add the requester, dataset and reason. Update only the decision, access and lock columns. Never delete |
| `audit_log` | Add rows |
| All others | Read only, so it cannot give anyone a role or change who owns a dataset |

### Audit log

A retry and a revoke write one row when they start and one when they end. An approval writes one for the decision and one for the grant. Refused attempts, such as a wrong role, are not recorded.

The app can read and add rows, but not change or delete them. It cannot give itself that right, because a workspace admin's account owns the tables. That owner can still change them, so the log protects against the app and its users, not against the database owner.

The audit log is in the same database as the requests, so a change and its audit row can be saved in one transaction.

## API

`POST /api/graphql`

| Query | Requester | Data owner | Admin | No role | Not signed in |
|---|---|---|---|---|---|
| `me` | Own account | Own account | Own account | Own account, no roles | Refused |
| `datasets` | All | All | All | Refused | Refused |
| `agents` | All | All | All | Refused | Refused |
| `requests` | Own | Own, and those for their datasets | All | Refused | Refused |
| `requestCounts` | Refused | Those for their datasets | All | Refused | Refused |
| `auditLog` | Refused | Refused | All | Refused | Refused |

| Mutation | Requester | Data owner | Admin | No role | Not signed in |
|---|---|---|---|---|---|
| `requestAccess` | Yes | Refused | Refused | Refused | Refused |
| `approve`, `reject`, `retryGrant` | Refused | For their datasets | All | Refused | Refused |
| `revoke` | Refused | Refused | All | Refused | Refused |

- Someone with several roles can do what any of them allows, but **nobody can approve or reject their own request**, not even an admin.
- Someone can retry the grant on their own request, because someone else has already approved it.
- An admin can revoke any approved request, even if its grant failed. Otherwise it would stay open and block a new one.
- Each call can make one change.
- The user comes from the headers Databricks adds after sign-in, never from the request body.
- Queries can be 5 levels deep. Pages hold 20 items by default and 50 at most. `requestCounts` covers 8 weeks by default and 26 at most.
- An unexpected error shows a reference number. The details are only in the server log.
- If Unity Catalog cannot be checked, the API returns an error. It does not guess.

## How access is changed

1. **Check.** The server checks the role, then builds the statement. If a name is unsafe or the person has no sign-in token, it stops with nothing saved.
2. **First transaction.** Saves the decision, its audit row and a lock on the request.
3. **Grant or revoke.** Runs in Unity Catalog as the signed-in person.
4. **Second transaction.** Saves the result and its audit row, and removes the lock.

| If | Then |
|---|---|
| Two people act at once | One wins. The other is told that someone else already acted |
| The grant fails | The request is approved, with access shown as failed. Retry is allowed |
| The revoke fails | Access still shows as granted, with the error |
| The statement runs for over 60 seconds | It is cancelled and recorded as failed |
| Databricks does not confirm the result | It is recorded as failed, and the lock stays until it runs out, so a late grant cannot overlap a revoke |
| The app stops halfway | The lock runs out 5 minutes after it began, and then retry works. Repeating a grant does no harm |

Lock times use the database's clock, so a wrong clock in the app does not matter. Cancelling gets 10 seconds more, so the longest wait is 70 seconds, well inside the 5-minute lock.

### What people are told

A grant can take a few minutes to work. Until Unity Catalog confirms that the person can read the table, the portal never says that access works. For the first 5 minutes it asks them to wait, and after that it tells them to contact the dataset's owner. It can only check this for the person signed in.

## The `sql` scope

**Why it is needed.** GRANT and REVOKE are SQL statements. Running them as the approver means the app never needs rights over the data, and Unity Catalog checks the approver's own rights. The narrower `sql:read` and `sql:restricted-query` scopes were tested and refused.

**The risk.** The scope is broad. It allows any SQL that the signed-in person could run themselves, including deleting a table they own. Databricks does not limit it to GRANT and REVOKE, so the limits below are in this server's code. If someone took control of the server, they could misuse the tokens of people using it at that time.

**What the server does to limit it:**

- It can build only two statements, `GRANT SELECT` and `REVOKE SELECT` on one table for one person. See `apps/portal/server/table-grants.ts`.
- The table and the person come from the database, never from the browser. Names must match a strict pattern and are then quoted.
- No route accepts SQL, and the role is checked before anything runs.
- Tokens are not saved or logged. With no token it refuses, and never falls back to the app's own identity.
- The app itself has no rights to the tables or the agents, so it could not grant access or read the data even by mistake.
- The warehouse ID is a plain setting in `app.yaml`, and the warehouse is not attached to the app. The app could still start this warehouse, because Databricks puts every app in the workspace's built-in `users` group, which can use it by default. This was already so before this release, and the code never does it.

## Genie

Before every Genie call, the portal checks that the person can read every table the agent needs. If not, it refuses, for new questions and old chats alike. It also refuses if the check fails.

The check is inside the Genie plugin (`apps/portal/server/guarded-genie.ts`). AppKit adds plugin routes before the app's own, so a check added in `server.extend()` would never run.

**Old chats can still be opened directly in Databricks.** A saved chat keeps its text after access is revoked. The portal blocks it, but someone the agent is still shared with can open their own old chat on the Databricks website and read the old answers. New questions there are refused. To close this, an admin must also remove the person's access to the agent. The portal cannot do that, because no scope available to apps allows it.

## Known limits

- **Rights in Databricks:** an approver must own the table or have MANAGE on it. Being the owner in the portal is not enough, and the grant then fails safely.
- **Other access a person needs:** SELECT is only useful with USE CATALOG and USE SCHEMA, and an agent must be shared with the person. An admin does both, outside the portal.
- **Other ways to have access:** revoking removes only the SELECT given directly to that person on that table. It does not remove access they have as an owner or through a group.
- **An answer in progress:** a Genie answer that has already started is not stopped by a revoke.
- **Other people's access:** the portal can check live access only for the person signed in. For anyone else it shows its own record.
- **Testing two people at once:** the tests prove that only one action wins, but the test database has a single connection, so they do not prove it under truly parallel use. That part relies on PostgreSQL's row locks.
- **Local development:** approving a request runs a real GRANT as you.
- **Dependencies:** some packages have published security advisories without a safe update. [Dependency advisories](dependency-advisories.md) lists them.
- **Idle database:** Lakebase stops when idle, so the first query after a break can be slow. Connecting is tried up to three times.

## Undo this release

Do these in order, from the repository root. The database changes can stay. One thing stops working: the previous version's `auditLog` query fails on pages that include a retry or a revoke, because it does not know the "started" result. The rows themselves are safe.

1. Get the previous version: `git switch --detach c18ff8a`. Its `databricks.yml` does not ask for the `sql` scope.
2. Deploy it: `databricks bundle deploy --profile storepulse`. This also restarts the app.
3. Check the scopes: `databricks apps get storepulse --profile storepulse`. `user_api_scopes` must list only `genie` and `catalog.tables:read`. If `sql` is still there, remove it in the app's settings under user authorization.
4. Return to your branch: `git switch -`.

Access already granted stays in Unity Catalog. Before undoing the release, revoke in the portal anything that should not stay. The previous version also does not block old Genie chats.

## Commands

Run these from the repository root, signed in to the Databricks CLI as the database owner.

| Command | What it does |
|---|---|
| `pnpm --filter @storepulse/portal run db:migrate` | Applies new migrations |
| `pnpm --filter @storepulse/portal run db:grant-app` | Gives the app's login its limited role. Needed once, after the database is first attached |
| `pnpm --filter @storepulse/portal run db:set-owner --dataset <id> --owner <email>` | Shows a change of a dataset's owner in the portal. Add `--apply` to save it. It changes nothing in Unity Catalog |
| `pnpm --filter @storepulse/portal run db:setup --requester <email>` | Shows the people, datasets and agents it would add. Add `--apply` to save them |

Never edit the SQL in a migration that has been applied. Add a new one.
