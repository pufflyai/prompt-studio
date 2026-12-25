import type { Database } from "bun:sqlite";
import { nativeSaveIdentity } from "../native/save-identity";
import type { DocumentStorage } from "./document-storage";
import { nativeMetadataOwner } from "./native-metadata";
import { removedPendingIds } from "./outcomes";
import { decodeStage } from "./staging";
import type { CommitBatch, PendingEntry, StagedEntry } from "./types";

const retained = `EXISTS (SELECT 1 FROM staged s WHERE s.owner = json_array('records-internal', 'native-carrier', p.id) AND s.operation = p.id AND json_extract(s.expected, '$.native.phase') = 'retained')`;

/** Ordinary queue only. Retained rows are still authoritative unresolved intent, not visible/sent work. */
export const readPending = (db: Database, documents: DocumentStorage) =>
  db
    .query<{ save: string; batch: number | null }, []>(
      `SELECT p.save, p.batch FROM pending p WHERE NOT ${retained} ORDER BY p.n`,
    )
    .all()
    .map((row) => ({ save: documents.loadSave(JSON.parse(row.save)), batch: row.batch }) as PendingEntry);

const retainedCarrier = (db: Database, id: string) => {
  const raw = db
    .query<Omit<StagedEntry, "expected"> & { expected: string }, [string, string]>(
      "SELECT * FROM staged WHERE owner = ? AND operation = ?",
    )
    .get(nativeMetadataOwner("native-carrier", id), id);
  const row = raw ? decodeStage(raw).native : undefined;
  return row?.type === "native-carrier" && row.phase === "retained" ? row : undefined;
};

/** Point access to the SAME original pending row, available only under its structural retained phase. */
export const readNativeRetainedPending = (db: Database, id: string, documents: DocumentStorage) => {
  const carrier = retainedCarrier(db, id);
  if (!carrier) return undefined;
  const raw = db
    .query<{ save: string; batch: number | null }, [string]>("SELECT save, batch FROM pending WHERE id = ?")
    .get(id);
  if (!raw) return undefined;
  const entry: PendingEntry = { save: documents.loadSave(JSON.parse(raw.save)), batch: raw.batch };
  if (
    nativeSaveIdentity(entry.save).saveHash !== carrier.body.saveHash ||
    (carrier.everAssigned && carrier.seal?.counter !== entry.batch)
  )
    throw new Error("Retained native pending identity differs from its original body/seal");
  return entry;
};

/** Native phase changes have already been applied in this same owning mutation. */
export const applyPending = (db: Database, batch: CommitBatch, documents: DocumentStorage) => {
  const replaced = batch.pendingReplace ? removedPendingIds(readPending(db, documents), batch.pendingReplace) : [];
  if (batch.pendingReplace) {
    db.query(`DELETE FROM pending AS p WHERE NOT ${retained}`).run();
    for (const entry of batch.pendingReplace)
      db.query("INSERT INTO pending (id, save, batch) VALUES (?, ?, ?)").run(
        entry.save.id,
        JSON.stringify(documents.storeSave(entry.save)),
        entry.batch,
      );
  }
  for (const save of batch.pendingAdd ?? [])
    db.query("INSERT OR IGNORE INTO pending (id, save, batch) VALUES (?, ?, NULL)").run(
      save.id,
      JSON.stringify(documents.storeSave(save)),
    );
  for (const id of batch.pendingRemove ?? []) {
    const carrier = retainedCarrier(db, id);
    if (carrier && carrier.retention?.bodyBacked !== true)
      throw new Error("Unresolved native pending bytes need durable file backing before removal");
    db.query("DELETE FROM pending WHERE id = ?").run(id);
  }
  if (batch.pendingAssign)
    for (const id of batch.pendingAssign.ids) {
      if (retainedCarrier(db, id)) throw new Error("A retained original native body cannot receive a new assignment");
      db.query("UPDATE pending SET batch = ? WHERE id = ?").run(batch.pendingAssign.counter, id);
    }
  return [...replaced, ...(batch.pendingRemove ?? [])];
};
