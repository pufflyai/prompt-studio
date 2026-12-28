import type { Database } from "bun:sqlite";
import {
  type OrderedDecision,
  type OrderedOperation,
  type OrderedRecord,
  type OrderedSkip,
  orderedBody,
} from "pst-sync/records";
import { assertStorageLimits, assetSchema } from "pst-sync-contracts";

// Only records with outstanding edits need an additional copy of the canonical value.
// Keep the original across edits until the last overlapping group has settled.
export function track(db: Database, operation: OrderedOperation) {
  const save = db.query("INSERT OR IGNORE INTO originals VALUES(?,(SELECT body FROM records WHERE id=?))");
  const link = db.query("INSERT INTO touches VALUES(?,?)");
  for (const { recordId } of operation.edits) {
    save.run(recordId, recordId);
    link.run(recordId, operation.operationId);
  }
}

export function addJournal(db: Database) {
  db.exec(`
 CREATE TABLE stream (singleton INTEGER PRIMARY KEY CHECK(singleton=1),epoch TEXT NOT NULL, document TEXT NOT NULL, cursor INTEGER NOT NULL);
 CREATE TABLE decisions (id TEXT PRIMARY KEY, admission TEXT NOT NULL, result TEXT NOT NULL, rejected TEXT, skipped TEXT) WITHOUT ROWID;
 CREATE TABLE originals (id TEXT PRIMARY KEY, body TEXT) WITHOUT ROWID;
 CREATE TABLE touches (record TEXT NOT NULL, operation TEXT NOT NULL REFERENCES operations(id),PRIMARY KEY(record,operation)) WITHOUT ROWID;
 CREATE INDEX pending ON operations(seq) WHERE envelope IS NOT NULL;
 PRAGMA user_version=3;
 `);
  // The prior experiment contained only local, unacknowledged edits.
  db.exec(`
 INSERT INTO originals SELECT id,NULL FROM records;
 INSERT INTO touches SELECT json_extract(e.value,'$.recordId'),o.id FROM operations o,json_each(o.envelope,'$.edits') e;
 `);
}

export function decision(db: Database, id: string) {
  const row = db.query<{ result: string }, [string]>("SELECT result FROM decisions WHERE id=?").get(id);
  return row ? (JSON.parse(row.result) as OrderedDecision) : undefined;
}

export function readOverlap(db: Database, operation: OrderedOperation) {
  const related = db.query<{ seq: number; envelope: string }, [string]>(
    "SELECT seq,envelope FROM touches JOIN operations ON operation=id WHERE record=?",
  );
  const base = db.query<{ body: string | null }, [string, string]>(
    "SELECT body FROM originals WHERE id=? UNION ALL SELECT body FROM records WHERE id=? LIMIT 1",
  );
  const ids = new Set(operation.edits.map((edit) => edit.recordId));
  const canonical = new Map<string, OrderedRecord>();
  const pending = new Map<number, OrderedOperation>();
  // Atomic groups can join several records. Follow those links, preserving local order.
  for (const id of ids) {
    const row = base.get(id, id);
    if (row?.body) canonical.set(id, JSON.parse(row.body) as OrderedRecord);
    for (const entry of related.all(id)) {
      if (pending.has(entry.seq)) continue;
      const other = JSON.parse(entry.envelope) as OrderedOperation;
      pending.set(entry.seq, other);
      for (const edit of other.edits) ids.add(edit.recordId);
    }
  }
  const remaining = [...pending]
    .sort(([a], [b]) => a - b)
    .map(([, op]) => op)
    .filter((op) => op.operationId !== operation.operationId);
  return { ids, canonical, remaining };
}

export function settle(
  db: Database,
  admission: string,
  result: OrderedDecision,
  operation: OrderedOperation,
  canonical: Map<string, OrderedRecord>,
  skipped: OrderedSkip[],
) {
  const id = operation.operationId;
  db.run("INSERT INTO decisions VALUES(?,?,?,(SELECT envelope FROM operations WHERE id=? AND ?='refused'),?)", [
    id,
    admission,
    JSON.stringify(result),
    id,
    result.state,
    skipped.length ? JSON.stringify(skipped) : null,
  ]);
  db.run("UPDATE operations SET envelope=NULL WHERE id=?", [id]);
  for (const { recordId } of operation.edits) {
    db.run("DELETE FROM touches WHERE record=? AND operation=?", [recordId, id]);
    const base = canonical.get(recordId);
    if (db.query("SELECT 1 FROM touches WHERE record=? LIMIT 1").get(recordId)) {
      db.run("UPDATE originals SET body=? WHERE id=?", [base ? JSON.stringify(base) : null, recordId]);
    } else db.run("DELETE FROM originals WHERE id=?", [recordId]);
  }
}

// A delete may supply new content. The ordered tombstone retains that body
// for restore, so validate newly written bytes even when no card is visible.
export function assetsFor(records: OrderedRecord[], operation: OrderedOperation) {
  const changes = new Set(operation.edits.filter((edit) => edit.changes.length).map((edit) => edit.recordId));
  const saved = records.filter((record) => !record.deleted || changes.has(record.recordId));
  if (saved.some((record) => record.deleted))
    assertStorageLimits(saved.map((record) => ({ recordId: record.recordId, deleted: false, ...orderedBody(record) })));
  return saved.flatMap((record) => {
    const body = orderedBody(record);
    return body.asset ? [assetSchema.parse(body.asset)] : [];
  });
}
