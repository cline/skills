import assert from "node:assert/strict";
import { mkdtempDisposableSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";

test("recover the November CSV after losing the acceptance reply", (t) => {
  const folder = mkdtempDisposableSync(join(tmpdir(), "export-test-"));
  t.after(() => folder.remove());

  // Reopen on each step so no in-memory request state survives.
  function connect(action) {
    const db = new DatabaseSync(join(folder.path, "fixture.db"));
    try {
      return action(db);
    } finally {
      db.close();
    }
  }

  connect((db) => db.exec(`
    CREATE TABLE orders (owner TEXT, month TEXT, cents INTEGER);
    INSERT INTO orders VALUES ('shop', '2026-11', 500), ('shop', '2026-12', 900),
                              ('shop', '2026-11', 250), ('other', '2026-11', 400);
    CREATE TABLE exports (owner TEXT, id TEXT, month TEXT, csv TEXT, PRIMARY KEY (owner, id));
  `));

  const owner = "shop";
  const id = "report-41"; // The client keeps this before sending.
  const month = "2026-11";
  const lookup = (account = owner) => connect((db) => db.prepare(
    "SELECT month, csv FROM exports WHERE owner = ? AND id = ?"
  ).get(account, id));

  function submit(filter, reply) {
    connect((db) => db.prepare(
      "INSERT INTO exports (owner, id, month) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"
    ).run(owner, id, filter));
    if (lookup().month !== filter) throw new Error("different filters");
    reply(202);
  }

  // Move reply() ahead of the commit to see the first lookup fail.
  assert.throws(() => submit(month, (status) => {
    assert.equal(status, 202);
    throw new Error("lost reply");
  }), /lost reply/);

  const pending = lookup();
  assert.ok(pending, "The request must be durable before the 202 reply");
  assert.equal(lookup("other"), undefined);
  assert.equal(pending.month, month);
  assert.equal(pending.csv, null);
  assert.throws(() => submit("2026-12", assert.fail), /different filters/);

  // One synthetic worker. Publish the small result in the same transaction.
  function processOne() {
    return connect((db) => {
      db.exec("BEGIN IMMEDIATE");
      const job = db.prepare("SELECT rowid, owner, month FROM exports WHERE csv IS NULL LIMIT 1").get();
      if (job) {
        const { total } = db.prepare(
          "SELECT sum(cents) AS total FROM orders WHERE owner = ? AND month = ?"
        ).get(job.owner, job.month);
        db.prepare("UPDATE exports SET csv = ? WHERE rowid = ?")
          .run(`month,cents\n${job.month},${total}\n`, job.rowid);
      }
      db.exec("COMMIT");
      return Boolean(job);
    });
  }

  assert.equal(processOne(), true);
  assert.equal(processOne(), false);
  assert.equal(lookup("other"), undefined);
  assert.equal(lookup().csv, "month,cents\n2026-11,750\n");
  assert.equal(connect((db) => db.prepare("SELECT count(*) AS count FROM exports").get().count), 1);
});
