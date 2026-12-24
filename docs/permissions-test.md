# Permissions test

Evidence that Genie, on the deployed app, runs as the signed-in user and respects that user's Unity Catalog permissions.

This file uses account IDs instead of email addresses, because the repo will be public.

| Name used here | What it is | ID |
|---|---|---|
| Owner | Workspace admin who owns the catalog, schema and tables | `78920380993200` |
| Second user | Test user, not an admin | `73900736043763` |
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

## Stage 3: a second user's access

Run on the deployed app, one round at a time. Every grant is made directly to the second user, never to a group.

### Questions used in each round

The same two questions are repeated, so only the permissions change. The correct answers come from SQL run by the owner.

| Label | Agent | Question | Correct answer |
|---|---|---|---|
| Q1 | Store Performance | What was total revenue by region in October 2026? | South $1,563,758.83; Midwest $1,441,996.39; Northeast $812,515.82; West $798,578.88 |
| Q2 | Labor and Staffing | How many labor hours were worked in each region in October 2026? | South 26,655; Midwest 25,400; Northeast 16,220; West 15,490 |

### Round 1: no access at all

**Statements run:** none. This is the starting state.

**Permissions read back:** the second user is active and not an admin. Their only group is the built-in `users` group, which has no access either. They have no access to the app, either agent, or the catalog, schema and four tables, directly or through a group.

| Test | Expected | Actual |
|---|---|---|
| Open the app | Refused | Refused, as expected |
| Open the Store Performance agent's link | Refused | Refused, as expected |
| Open the Labor and Staffing agent's link | Refused | Refused, as expected |

**Logged user:** none. The query history has no query by the second user.

**Result:** pass.

### Round 2: the app and both agents, but no tables

**Changes made:** the app and agents use Databricks permissions, not SQL grants, so there are no `GRANT` statements in this round. `<second user>` stands for the account in the table at the top.

```bash
databricks apps update-permissions storepulse --json '{"access_control_list":[{"user_name":"<second user>","permission_level":"CAN_USE"}]}'
databricks permissions update genie 01f1ff2bf0201bedabe3fa55bb17c284 --json '{"access_control_list":[{"user_name":"<second user>","permission_level":"CAN_RUN"}]}'
databricks permissions update genie 01f1ff2bf06f11b8898d5460d4ffeda9 --json '{"access_control_list":[{"user_name":"<second user>","permission_level":"CAN_RUN"}]}'
```

**Permissions read back:** `CAN_USE` on the app and `CAN_RUN` on both agents, all direct. Still nothing on the catalog, schema or tables.

**Timing:** changed at 00:28:31 to 00:28:33 UTC on 2026-12-24, and visible when read back by 00:28:38.

| Test | Expected | Actual |
|---|---|---|
| Open the app | Opens and shows the second user's own email | Opened, and showed their own email |
| Q1 to Store Performance | Refused, no figures | Refused. Genie named `inventory`, `sales` and `stores` as missing |
| Q2 to Labor and Staffing | Refused, no figures | Refused. Genie named `sales`, `shifts` and `stores` as missing |

**Logged user:** Genie recorded both questions under the second user, `73900736043763` (00:31:14 and 00:31:41 UTC). Neither reached the query history, because Genie refused before running any SQL.

**Stored error**, the same for both apart from the table names:

> PERMISSION_DENIED: [...] No access to 'storepulse.storepulse.inventory', 'storepulse.storepulse.sales', and 'storepulse.storepulse.stores'. To use this Genie agent, you must have SELECT on each data asset, and at least USE CATALOG and USE SCHEMA on the containing catalog and schema.

The app's own log shows this error only as `[object Object]`, so the reason had to be read from Genie.

**Result:** pass.

### Round 3: add stores and sales

**Statements run:**

```sql
GRANT USE CATALOG ON CATALOG storepulse TO `<second user>`;
GRANT USE SCHEMA ON SCHEMA storepulse.storepulse TO `<second user>`;
GRANT SELECT ON TABLE storepulse.storepulse.stores TO `<second user>`;
GRANT SELECT ON TABLE storepulse.storepulse.sales TO `<second user>`;
```

**Permissions read back:** `USE CATALOG`, `USE SCHEMA`, and `SELECT` on `stores` and `sales`, all direct. Nothing on `inventory` or `shifts`.

**Timing:** granted by 00:32:40 UTC on 2026-12-24, and visible when read back by 00:32:46.

| Test | Expected | Actual |
|---|---|---|
| Q1 to Store Performance, which needs only `sales` and `stores` | Refused, because `inventory` is missing | Refused. Genie named only `inventory` as missing |
| Q2 to Labor and Staffing | Refused, because `shifts` is missing | Refused. Genie named only `shifts` as missing |

**Logged user:** Genie recorded both questions under the second user, `73900736043763` (00:33:53 and 00:34:28 UTC), both with `PERMISSION_DENIED`. No SQL ran, so neither is in the query history.

**Result:** pass. Q1 needs only tables the user can read, and was still refused. This confirms that Genie requires access to every table attached to an agent, which is why there are two agents.

### Round 4: add inventory

**Statement run:**

```sql
GRANT SELECT ON TABLE storepulse.storepulse.inventory TO `<second user>`;
```

**Permissions read back:** `SELECT` on `stores`, `sales` and `inventory`, all direct. Nothing on `shifts`.

**Timing:** granted at 00:34:50 UTC on 2026-12-24, and visible when read back by 00:35:01.

Q3 is asked to Store Performance: "What was total labor cost in October 2026?" The correct figure, which must not appear, is $1,453,025.00.

| Test | Expected | Actual |
|---|---|---|
| Q1 to Store Performance | Correct answer | Answered. All four figures match the correct answer |
| Q3 to Store Performance | No labor cost figure | No figure given. Genie said it has no labor cost data |
| Q2 to Labor and Staffing | Refused, because `shifts` is missing | Refused. Genie named only `shifts` as missing |

**Genie's reply to Q3:**

> There is no table or column related to labor cost in the provided database schema, so I cannot answer this question. Please ask about sales, inventory, or store information.

**Logged user:** the query history shows Q1 as query `01f1ff32-2ec8-1348-94a8-87cc5bf65d09` (00:37:22 UTC), with both `user_id` and `executed_as_user_id` set to the second user, `73900736043763`. Q3 ran no SQL. Q2 was refused before any SQL ran (00:38:35 UTC).

**Time to take effect:** the first question, 2 minutes 29 seconds after the grant, worked. It may have worked sooner; nobody tried earlier.

**Result:** pass.

### Round 5: add shifts

**Statement run:**

```sql
GRANT SELECT ON TABLE storepulse.storepulse.shifts TO `<second user>`;
```

**Permissions read back:** `SELECT` on all four tables, all direct.

**Timing:** granted at 00:39:07 UTC on 2026-12-24, and visible when read back at 00:39:08.

| Test | Expected | Actual |
|---|---|---|
| Q1 to Store Performance | Correct answer | Answered. All four figures match |
| Q2 to Labor and Staffing | Correct answer | Answered. All four figures match |

**Logged user:** the second user, `73900736043763`, as both `user_id` and `executed_as_user_id`:

| Question | Query ID | Started (UTC) |
|---|---|---|
| Q1 | `01f1ff32-8fc6-19b6-b5fe-9517ccf08d7b` | 00:40:05 |
| Q2 | `01f1ff32-a0e2-1f98-992c-1474f87dd5f0` | 00:40:33 |

**Time to take effect:** the first Labor and Staffing question, 1 minute 23 seconds after the grant, worked. It may have worked sooner; nobody tried earlier.

**Result:** pass.

### Round 6: revoke shifts

**Statement run:**

```sql
REVOKE SELECT ON TABLE storepulse.storepulse.shifts FROM `<second user>`;
```

**Permissions read back:** `SELECT` on `stores`, `sales` and `inventory`. Nothing on `shifts`.

**Timing:** revoked at 00:41:21 UTC on 2026-12-24, and gone when read back in the same second.

| Test | Expected | Actual |
|---|---|---|
| Reload the old Labor and Staffing chat from round 5 | Unknown. This test finds out | **Still opens, and the app still sent the old labor hours and results table** |
| Ask a new question in that old chat | Refused, no figures | Refused. Genie named only `shifts` as missing |
| Q2 to Labor and Staffing in a new chat | Refused, because `shifts` is missing | Refused. Genie named only `shifts` as missing |
| Q1 to Store Performance | Correct answer | Answered. All four figures match |

**Logged user:** Genie recorded both refused questions under the second user, `73900736043763` (00:43:38 and 00:44:28 UTC), and ran no SQL for them. Q1 is query `01f1ff33-422c-16c7-b560-2468f7950ef5` (00:45:04 UTC), with the second user as both `user_id` and `executed_as_user_id`.

**Time to take effect:** the first question, 2 minutes 17 seconds after the revoke, was refused. It may have worked sooner; nobody tried earlier.

**Result:** pass for new questions. The old chat is a known limitation.

#### Known limitation: old answers stay visible

Revoking access blocks new questions, but Genie keeps saved chats, and they still open.

- **What the tester saw:** the old chat opened. They did not confirm seeing the figures themselves.
- **What the app sent:** at 00:52:24 UTC, 11 minutes after the revoke, the app sent the second user 3,428 bytes for this chat. Rebuilding that response from the saved chat gives exactly 3,428 bytes with the written answer and results table, and 2,545 without the table. So both were sent.
- **Where it came from:** the query history shows no query on `shifts` by the second user after the revoke, so this was a saved copy, not a new read.

To consider for the portal: do not reopen old chats for an agent the user has lost access to, and remove the user's access to the agent as well as the table. The portal has blocked old chats since Stage 5, as the last section shows. Removing access to the agent is still done by hand.

### Round 7: revoke everything

**Statements run:**

```sql
REVOKE SELECT ON TABLE storepulse.storepulse.stores FROM `<second user>`;
REVOKE SELECT ON TABLE storepulse.storepulse.sales FROM `<second user>`;
REVOKE SELECT ON TABLE storepulse.storepulse.inventory FROM `<second user>`;
REVOKE USE SCHEMA ON SCHEMA storepulse.storepulse FROM `<second user>`;
REVOKE USE CATALOG ON CATALOG storepulse FROM `<second user>`;
```

App and agent access was removed by setting the direct permissions back to what they were before round 2:

```bash
databricks apps set-permissions storepulse --json '{"access_control_list":[{"user_name":"<owner>","permission_level":"CAN_MANAGE"}]}'
databricks permissions set genie 01f1ff2bf0201bedabe3fa55bb17c284 --json '{"access_control_list":[]}'
databricks permissions set genie 01f1ff2bf06f11b8898d5460d4ffeda9 --json '{"access_control_list":[]}'
```

**Permissions read back:** the second user has no access to the app, either agent, or the catalog, schema and four tables, directly or through a group. This is the same as round 1.

**Timing:** revoked between 00:55:28 and 00:55:40 UTC on 2026-12-24, and gone when read back by 00:55:46.

| Test | Expected | Actual |
|---|---|---|
| Open the app | Refused | Refused in the end, but it still opened for the first few minutes. See below |
| Open the old Labor and Staffing chat in the app | Refused | Refused, as expected |
| Open the Store Performance agent's link | Refused | Refused, as expected |
| Open the Labor and Staffing agent's link | Refused | Refused, as expected |

**Logged user:** none. After the revoke, the second user sent no Genie questions and ran no queries.

**Time to take effect:** app access was removed at 00:55:39 UTC. The app's log shows the page still opening for the second user at 00:58:34 and 00:59:02, then refusing with a 403 error at 01:00:22. So removing app access took between 3 minutes 23 seconds and 4 minutes 43 seconds to work. No chat was loaded and no question was asked in that time, so what an old chat would have shown then is not known.

**Result:** pass, with a delay before the app started refusing.

### Final check

At 01:00:44 UTC on 2026-12-24, the second user had no access to the app, either agent, or the catalog, schema and four tables, directly or through a group. No other user or group had a grant on the data. The app's scopes were unchanged. The account itself is still active in the workspace.

### Summary

| Round | Tables the second user could read | Store Performance | Labor and Staffing |
|---|---|---|---|
| 1 | None, and no app or agent access | Refused | Refused |
| 2 | None | Refused | Refused |
| 3 | `stores`, `sales` | Refused | Refused |
| 4 | `stores`, `sales`, `inventory` | Works | Refused |
| 5 | All four | Works | Works |
| 6 | `stores`, `sales`, `inventory` | Works | Refused |
| 7 | None, and no app or agent access | Refused | Refused |

Every new question was answered or refused according to the second user's own table access, and every query ran as them.

| Change | When it was confirmed working |
|---|---|
| Grant `inventory` | First try, 2 minutes 29 seconds later |
| Grant `shifts` | First try, 1 minute 23 seconds later |
| Revoke `shifts` | First try, 2 minutes 17 seconds later |
| Remove app access | Still open after 3 minutes 23 seconds, refused by 4 minutes 43 seconds |

The first three are upper limits: the change may have worked sooner.

## Stage 5: an approver without the rights in Databricks

Tested on the deployed app on 2026-12-24 (UTC). Being a dataset's owner in the portal must not be enough to give anyone access. Only Unity Catalog decides that.

The second user was made the owner of `shifts` in the portal. In Databricks the table still belonged to the owner. The owner then requested `shifts`, and the second user approved it. This was done twice, with different rights in Databricks.

| | Case 1: no rights at all | Case 2: can open the catalog |
|---|---|---|
| Second user's rights | None on the catalog, schema or tables | `USE CATALOG` and `USE SCHEMA`. None on the tables |
| Portal request | 1 | 3 |
| Approved (UTC) | 03:27:51 | 04:18:15 |
| Decision in the portal | Approved | Approved |
| Access in the portal | Failed, `NOT_ALLOWED` | Failed, `NOT_ALLOWED` |
| Grants on the four tables afterwards | None | None |
| Query ID | `01f1ff4a-0034-10a2-abeb-a3e01f4bb8a8` | `01f1ff51-0a49-1235-a590-3dbd32768fcb` |
| `user_id` and `executed_as_user_id` | Second user, `73900736043763` | Second user, `73900736043763` |

**Databricks' reasons**, from the query history:

> Case 1: PERMISSION_DENIED: Principal '<second user>' does not have USE CATALOG on Catalog 'storepulse'.

> Case 2: PERMISSION_DENIED: Principal '<second user>' does not have MANAGE on Table 'storepulse.storepulse.shifts'.

Case 1 was stopped at the catalog, so it says nothing about the table. Case 2 is the more realistic one, and shows that opening the catalog is not enough: the approver must own the table or have MANAGE on it.

**Audit log**, the same for both cases apart from the request:

| Action | Who | Result |
|---|---|---|
| `request` | Owner | `success` |
| `approve` | Second user | `success` |
| `grant` | Second user | `failed`, `NOT_ALLOWED: PERMISSION_DENIED` |

**What the second user saw:** "Access may not be working. The person who tried does not have the right to change access to this table in Databricks."

**Result:** pass. In both cases the decision was saved, no access was given, and the statement ran as the approver, not the app.

### Retry and revoke

The same requests were used to test the other actions. The owner ran all of these, and has the rights because they own the tables.

| Action | Request | Time (UTC) | Read back from Databricks |
|---|---|---|---|
| Approve a request from the second user | 2 | 03:41:51 | `SELECT` on `shifts` for the second user |
| Revoke it | 2 | 04:05:14 | No grants on `shifts` |
| Retry the failed grant from case 1 | 1 | 04:10:51 | `SELECT` on `shifts` for the owner |
| Revoke it | 1 | 04:12:09 | No grants on `shifts` |
| Revoke the failed grant from case 2, to close it | 3 | 04:20:55 | No grants on `shifts` |

The retry shows that a failed grant can be completed by someone with the rights. It does not show that the grant is what gave access, because the owner could already read the table.

### Not tested yet

This is covered by automated tests, but has not been shown on the deployed app:

- Two people acting on the same request at the same moment.

### Undo and final check

Between 04:22:49 and 04:22:53 UTC, `shifts` was returned to the owner in the portal, and the second user's data owner role, `USE CATALOG`, `USE SCHEMA` and app access were removed.

**Read back at 04:22:53:** the second user has no access to the app, either agent, or the catalog, schema and four tables, directly or through a group. No other user or group has a grant on the data. All three requests are recorded as revoked.

App access can take a few minutes to stop working, as round 7 of Stage 3 showed. This time nobody tried to open the app afterwards.

Three things stay on purpose: the second user's account, their requester role in the portal, which gives no access to data, and the test requests with their audit rows.

## Stage 5: from request to answer, and blocked again

Tested on the deployed app on 2026-12-24 (UTC), with the same version as above. This shows that an approval in the portal really gives access, and that the portal closes an agent when any of its tables is missing.

**Setup:** the second user could open the app, the catalog, the schema and the Store Performance agent, but had no access to any table. The question each time was "What was total revenue by region in October 2026?"

| Step | Time (UTC) | Result |
|---|---|---|
| Second user asks, with no table access | 06:08:15 | 403. No query ran as them |
| They request `stores`, `sales` and `inventory` | 06:10:43 to 06:11:13 | Three requests saved |
| The owner approves all three | 06:12:26 to 06:12:35 | Three `SELECT` grants, each run as the owner |
| Second user asks again | 06:13:50 | Answered. The query ran as the second user |
| The owner revokes `inventory` only | 06:17:24 | Grant gone. `stores` and `sales` still granted |
| Second user asks again | 06:25:24 | 403. No query ran |
| Second user opens the saved chat from 06:13 | 06:27:31 | 403, "You need access to these datasets first: inventory." |

The answer matched the expected figures: South $1,563,758.83, Midwest $1,441,996.39, Northeast $812,515.82 and West $798,578.88.

The question needs only `stores` and `sales`, so the last two rows show that the portal requires every table of the agent, not just the ones a question uses.

**How it was checked:** the app's log for the account, address and status of each Genie call, Databricks' query history for who ran each statement, and the grants read back from Unity Catalog.

**Result:** pass.

- The saved chat was opened by its API address, not through the chat page. The page loads old chats from that same address.
- An earlier try at the last two steps did not count. It was made from the owner's account and opened a different chat.
- At the time of this test, the chat page showed only "HTTP 403" when it was blocked. Stage 6 changed it to name the missing datasets.

### Final undo

The second user's access to the app, the agent, the catalog and the schema was removed by 06:28:18 UTC. The owner then revoked `sales` and `stores` in the portal, at 06:29:43 and 06:29:45.

**Read back at 06:30 UTC:** the second user has no access to the app, either agent, or the catalog, schema and four tables, directly or through a group. No other user or group has a grant on the data. All six test requests are recorded as revoked. The second user's account, their requester role, the requests and the audit rows stay on purpose, as before.
