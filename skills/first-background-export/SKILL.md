---
name: first-background-export
description: Design the first CSV export that outlives an HTTP request. Use for a slow report, a closed tab, or a lost 202 response when the app needs a way to recover the original download.
---

# Keep an export after the tab closes

Start at the button and trace the request to the query and the download. Identify which component has to stay alive for the export to finish.

**If someone may have submitted a real export already, stop before running anything.** Find the original request ID and input in the app's existing history. With permission, check the status under the same account. If the receipt is missing or the filters differ, report the uncertainty. Never submit an export to discover whether an earlier submit worked.

## Choose where the export runs

For a new implementation, check the expected time for the largest export, the host's request limit, how fresh the data must be and where the worker can read it. Ask about missing facts. Don't paste rows or credentials into a planner.

- If the export fits comfortably within the request limit and the user can cancel it by closing the tab, keep the current handler.
- If a queue already meets the deadline including wait time, use it.
- A 90-second query over live PostgreSQL rows needs a worker with database access. With no queue yet, a committed request row can double as the queue. Decide whether to read rows as of submission or as of execution.
- A fixed input on one machine can use a separate local worker if both processes share the same persistent private disk. A serverless temporary folder won't work across hosts.

If this project already uses `@primitivesystemsdev/first-worker@0.91.0` and its CLI is on your path, compare the last two cases in an empty private directory with Node 24.24+ on 24.x or 26.15.1+ on 26.x. Skip this step if the CLI is absent. The demos use synthetic facts and don't inspect your app.

```sh
primitive-first-worker --where --demo query
primitive-first-worker --where --demo csv
```

Expect `database_queue` and `local_worker` respectively. Check the assumptions against the app before recommending either.

## Test the missing reply

Give the client an ID it can recover **before** sending the request. On the server, bind the ID to the authenticated owner and normalized filters. Store the request durably before returning 202. Reusing the ID with different filters must fail.

Run the [sample test](scripts/lost-reply.test.mjs) from this skill directory with Node 24.24+ on 24.x or 26.15.1+ on 26.x. It creates a private temporary SQLite database, uses synthetic orders and removes the database afterward. It needs no packages or account.

```sh
node scripts/lost-reply.test.mjs
```

Port the test to the project's existing test runner using a disposable store. Drop the response after commit, close the request handler, then reopen the status page with the original ID. Check that another account cannot see the request or contribute rows to the CSV. The original account should see pending, then download the correct CSV after a worker pass. A second pass should find no more work. Count submissions and verify the file contents, even when the page says “done”.

The sample holds a SQLite write lock for a tiny sum. Keep slow work outside that transaction. For production, also test concurrent claims, interrupted writes and recovery after the worker dies. Return the chosen execution path, the evidence for it, the test outcome and any untested failure cases.
