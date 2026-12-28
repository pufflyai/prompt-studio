import type { Database } from "bun:sqlite";

// Only the generated local command host registers an outbox. Enqueue on
// the same writer as the source operation. Never acknowledge before the
// receiving journal has durably saved the idempotent request.
export const deliveries = (db: Database) => ({
  initialize() {
    db.exec(
      "CREATE TABLE deliveries(operation TEXT PRIMARY KEY, message TEXT NOT NULL CHECK(json_valid(message))) STRICT, WITHOUT ROWID",
    );
  },
  save(operation: string, message: string | undefined, decision: string | undefined, count: number) {
    if (message === undefined) return;
    if (decision !== "accepted" || count !== 1) throw Error("Expected one local change");
    db.run("INSERT INTO deliveries VALUES(?,?)", [operation, message]);
  },
  next() {
    return db
      .query<{ operation: string; message: string }, []>(
        "SELECT operation,message FROM deliveries ORDER BY operation LIMIT 1",
      )
      .get();
  },
  acknowledge(operation: string, message: string) {
    db.run("DELETE FROM deliveries WHERE operation=? AND message=?", [operation, message]);
  },
});
