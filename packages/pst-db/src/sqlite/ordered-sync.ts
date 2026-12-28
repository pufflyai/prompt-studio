import type { Database } from "bun:sqlite";
import { openUpdate, type SyncSpace, sealUpdate } from "pst-sync/encryption";
import {
  applyBoundedOrderedOperation,
  type OrderedAdmission,
  type OrderedDecision,
  type OrderedOperation,
  type OrderedRecord,
  operationDependencies,
  orderedBody,
  projectBoundedOrderedOperation,
} from "pst-sync/records";
import {
  type DocumentRelay,
  decodeOrderedEntry,
  decodeRecordFrame,
  encodeOrderedEntry,
  encodeRecordFrame,
} from "pst-sync/relay";
import { assertStorageLimits, fingerprint, type Json, type Scope, type StoredUpdate } from "pst-sync-contracts";
import { decision, readOverlap, settle } from "./pending";

interface Store {
  db: Database;
  scope: Scope;
  revision: () => string;
  pending: (limit: number) => OrderedOperation[];
  replace: (id: string, record: OrderedRecord | undefined) => void;
  finish: () => void;
}
interface Connection {
  space: SyncSpace;
  epoch: string;
  relay: DocumentRelay;
}

// This experiment exercises one structured admission per encrypted update.
// Reject everything that needs native text, blob transfer, replacement state or a new epoch.
function structured(operation: OrderedOperation) {
  for (const id of [operation.operationId, ...operation.edits.map((edit) => edit.recordId)]) {
    if (!id || id.includes("\0") || Buffer.from(id).toString() !== id) throw Error("Invalid stream key");
  }
  if (
    operation.supersedes?.length ||
    operation.edits.some(
      (edit) =>
        edit.texts?.length || edit.changes.some((change) => change.path[0] !== "value" && change.path[0] !== "shared"),
    )
  )
    throw Error("Unsupported structured admission");
}
function dependencies(db: Database, operation: OrderedOperation, latest?: OrderedDecision) {
  const known = new Map<string, OrderedDecision>();
  for (const [id, identity] of operationDependencies(operation)) {
    const result = latest?.operationId === id ? latest : decision(db, id);
    if (!result) continue;
    if (result.fingerprint !== identity) throw Error("Dependency identity mismatch");
    known.set(id, result);
  }
  return known;
}
function admissionFor(db: Database, epoch: string, operation: OrderedOperation) {
  structured(operation);
  const known = dependencies(db, operation);
  if (known.size !== operationDependencies(operation).size) return;
  return {
    epoch,
    operation,
    dependencies: [...known.values()].map(({ operationId, fingerprint, epoch }) => ({
      operationId,
      fingerprint,
      epoch,
    })),
  };
}

async function unpack(space: SyncSpace, documentId: string, update: StoredUpdate) {
  const frame = decodeRecordFrame(await openUpdate(space, documentId, update));
  if (frame.format !== "ordered" || frame.assets.length || frame.blob || frame.records.length !== 1)
    throw Error("Unsupported record frame");
  const row = frame.records[0]!;
  const entry = await decodeOrderedEntry(row.bytes);
  if (entry.type !== "admission" || encodeOrderedEntry(entry).recordId !== row.recordId)
    throw Error("Expected ordered admission");
  return entry.admission;
}

async function reconcile(store: Store, admission: OrderedAdmission, identity: string) {
  const { db } = store;
  const { operation, epoch } = admission;
  const id = operation.operationId;
  const delivered = db.query<{ admission: string }, [string]>("SELECT admission FROM decisions WHERE id=?").get(id);
  if (delivered) {
    if (delivered.admission !== identity) throw Error("Changed delivery");
    return;
  }
  const local = db.query<{ envelope: string | null }, [string]>("SELECT envelope FROM operations WHERE id=?").get(id);
  if (local && (!local.envelope || JSON.parse(local.envelope).fingerprint !== operation.fingerprint))
    throw Error("Conflicting local operation");
  const known = dependencies(db, operation);
  if (known.size !== operationDependencies(operation).size || known.size !== admission.dependencies.length)
    throw Error("Missing decision");
  for (const dep of admission.dependencies) {
    const result = known.get(dep.operationId);
    if (result?.fingerprint !== dep.fingerprint || result.epoch !== dep.epoch) throw Error("Incorrect dependency");
  }
  const { ids, canonical, remaining } = readOverlap(db, operation);
  const result = await applyBoundedOrderedOperation(canonical, operation, epoch, undefined, known);
  if (result.records.some((record) => record.deleted))
    assertStorageLimits(
      result.records.map((record) => ({ recordId: record.recordId, deleted: false, ...orderedBody(record) })),
    );
  for (const record of result.records) canonical.set(record.recordId, record);
  const visible = new Map(canonical);
  for (const other of remaining) {
    const projected = await projectBoundedOrderedOperation(visible, other, dependencies(db, other, result.decision));
    for (const record of projected) visible.set(record.recordId, record);
  }
  return () => {
    settle(db, identity, result.decision, operation, canonical);
    for (const id of ids) store.replace(id, visible.get(id));
    store.finish();
  };
}

export function orderedStream(store: Store) {
  const { db, scope } = store;
  return async ({ space, epoch, relay }: Connection) => {
    if (space.projectId !== scope.workbenchId || space.spaceOwner !== scope.accountId)
      throw Error("Wrong stream owner");
    const documentId = await space.documentId(JSON.stringify([scope.extensionId, "record-stream"]));
    if (!epoch) throw Error("Missing epoch");
    const cursor = () => {
      const row = db
        .query<{ epoch: string; document: string; cursor: number }, []>("SELECT epoch,document,cursor FROM stream")
        .get();
      if (row?.epoch !== epoch) throw Error("Unexpected stream epoch");
      if (row.document !== documentId) throw Error("Unexpected stream document");
      return row.cursor;
    };
    db.transaction(() => {
      db.run("INSERT OR IGNORE INTO stream VALUES(1,?,?,0)", [epoch, documentId]);
      cursor();
    }).immediate();
    const push = async () => {
      for (const operation of store.pending(50)) {
        const admission = admissionFor(db, epoch, operation);
        if (!admission) break;
        const row = encodeOrderedEntry({ type: "admission", admission });
        const frame = encodeRecordFrame({ format: "ordered", records: [row], assets: [] });
        await relay.update(await sealUpdate(space, documentId, frame, []));
      }
    };
    const receive = async (update: StoredUpdate) => {
      const admission = await unpack(space, documentId, update);
      structured(admission.operation);
      if (admission.epoch !== epoch) throw Error("Unexpected admission epoch");
      const identity = await fingerprint(admission as unknown as Json);
      const at = store.revision();
      if (update.sequence !== cursor() + 1) throw Error("Unexpected sequence");
      const publish = await reconcile(store, admission, identity);
      db.transaction(() => {
        if (at !== store.revision() || update.sequence !== cursor() + 1)
          throw Error("Concurrent change, retry download");
        publish?.();
        db.run("UPDATE stream SET cursor=?", [update.sequence]);
      }).immediate();
    };
    const pull = async () => {
      const page = await relay.read(cursor());
      if (page.status !== "updates" || page.state || page.lastSequence < cursor())
        throw Error("Stream recovery required");
      for (const update of page.updates) await receive(update);
    };
    const refused = (id: string) => {
      const row = db.query<{ rejected: string | null }, [string]>("SELECT rejected FROM decisions WHERE id=?").get(id);
      return row?.rejected ? (JSON.parse(row.rejected) as OrderedOperation) : undefined;
    };
    return { push, pull, cursor, refused };
  };
}
