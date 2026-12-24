# Database and API

The portal keeps its own records in Lakebase (PostgreSQL) and reads them through a GraphQL API. The coffee chain's data stays in Unity Catalog. The app has no access to it.

## Who runs what

| Work | Runs as | Why |
|---|---|---|
| Reading the portal's database | The app | The database belongs to the portal |
| Checking whether you can read a table | The signed-in user | Only Unity Catalog knows the current answer |
| Asking a Genie agent | The signed-in user | Unity Catalog then limits the answer to that person's access |

The app asks users for two scopes: `genie`, and `catalog.tables:read`, which looks up tables but cannot run SQL.

## Tables

All are in the `portal` schema. The first migration is `apps/portal/db/migrations/001_portal-schema.sql`.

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

### Audit log

The app can read and add rows, but not change or delete them. It cannot give itself that right, because a workspace admin's account owns the tables. That owner can still change them, so the log protects against the app and its users, not against the database owner.

The audit log is in the same database as the requests, so a change and its audit row can be saved in one transaction.

## API

`POST /api/graphql`, read-only for now.

| Query | Requester | Data owner | Admin | No role | Not signed in |
|---|---|---|---|---|---|
| `me` | Own account | Own account | Own account | Own account, no roles | Refused |
| `datasets` | All | All | All | Refused | Refused |
| `agents` | All | All | All | Refused | Refused |
| `requests` | Own | Own, and those for their datasets | All | Refused | Refused |
| `auditLog` | Refused | Refused | All | Refused | Refused |

- The user comes from the headers Databricks adds after sign-in, never from the request body.
- Queries can be 5 levels deep. Pages hold 20 items by default and 50 at most.
- An unexpected error shows a reference number. The details are only in the server log.
- If Unity Catalog cannot be checked, the API returns an error. It does not guess.

## Findings for approvals

Tested with a temporary table and temporary sign-ins, which were removed afterwards.

- GRANT and REVOKE can run as the signed-in approver, so the app never needs rights over the data. This needs the `sql` scope. The narrower `sql:read` and `sql:restricted-query` scopes were refused. The app does not ask for `sql` yet.
- The approver must own the table or have MANAGE on it.
- A requester also needs USE CATALOG and USE SCHEMA before SELECT is of any use. An admin gives these once.
- Apps cannot change who an agent is shared with, because no scope available to apps allows it.

## Known limits

- **Old chats:** a saved Genie chat keeps its text after access is revoked. The next step is to block such chats in the portal, without deleting them. Someone the agent is still shared with could open their old chat directly in Databricks. Deleting is permanent, and would need an admin sign-in that can list everyone's chats.
- **Other people's access:** the portal can check live access only for the person signed in. For anyone else it shows its own record.
- **Idle database:** Lakebase stops when idle, so the first query after a break can be slow. Reads are tried up to three times.

## Commands

Run these from the repository root, signed in to the Databricks CLI as the database owner.

| Command | What it does |
|---|---|
| `pnpm --filter @storepulse/portal run db:migrate` | Applies new migrations |
| `pnpm --filter @storepulse/portal run db:grant-app` | Gives the app's login its limited role. Needed once, after the database is first attached |
| `pnpm --filter @storepulse/portal run db:setup --requester <email>` | Shows the people, datasets and agents it would add. Add `--apply` to save them |

Never edit a migration that has been applied. Add a new one.
