# Permissions test

Evidence that Genie, on the deployed app, runs as the signed-in user and respects that user's Unity Catalog permissions.

This file uses account IDs instead of email addresses, because the repo will be public.

| Name used here | What it is | ID |
|---|---|---|
| Owner | Workspace admin who owns the catalog, schema and tables | `78920380993200` |
| App | The app's own service principal, `app-1t2f4d storepulse` | `72634531532368` |

## Stage 2: Genie runs as the signed-in user

Tested on 2026-12-23 (US time; the query times below are UTC), using the deployed app, not local development.

### Setup

| Check | Result |
|---|---|
| User scopes, read back after the deploy | `genie`, plus the identity-only defaults `iam.access-control:read` and `iam.current-user:read` |
| App's grants on the catalog, schema and four tables | None, direct or inherited. No other user or group has a grant either |
| App's access to the two agents | None. Only the `admins` group is listed, and the app is not in it |
| Resources attached to the app | None |

So the app itself cannot use either agent or read any table.

### Questions asked in the app

The owner signed in, approved the consent screen and asked each agent one question. Both answers match SQL that was written separately.

| | Store Performance | Labor and Staffing |
|---|---|---|
| Question | How many units did Drive-thru stores sell in October 2026, by product category? | What was total labor cost by shift in October 2026? |
| Answer | Drink 174,630; Food 58,590 | Morning $618,267.50; Midday $465,712.50; Evening $369,045.00 |
| Matches separate SQL | Yes | Yes |

### Who ran the queries

From the Databricks query history (`/api/2.0/sql/history/queries`):

| | Store Performance | Labor and Staffing |
|---|---|---|
| Query ID | `01f1ff2e-d70e-1ba3-9336-3a1838618484` | `01f1ff2e-eecb-1797-80fd-91fe9893c565` |
| Started (UTC) | 2026-12-24 00:13:26 | 2026-12-24 00:14:06 |
| Source | Genie agent `01f1ff2bf0201bedabe3fa55bb17c284` | Genie agent `01f1ff2bf06f11b8898d5460d4ffeda9` |
| `user_id` | Owner, `78920380993200` | Owner, `78920380993200` |
| `executed_as_user_id` | Owner, `78920380993200` | Owner, `78920380993200` |

None of the 60 most recent queries in the history was run by the app.

### Conclusion

Genie ran as the signed-in user. Two facts support this: the query history names the owner, and the app has no access of its own that could have produced the answers.

An automated test in `apps/portal/server/portal.test.ts` also checks that a Genie question with no user token is refused with a 401 error.

### What this does not prove yet

The owner can read every table, so this does not show that Genie refuses someone who lacks access. Stage 3 tests that with a second user.
