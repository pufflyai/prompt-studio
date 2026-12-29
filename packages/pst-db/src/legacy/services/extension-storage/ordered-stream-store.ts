import { and } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import type { SyncSpace } from "pst-sync/encryption";
import { coreOwnerId, type OrderedAdmission } from "pst-sync/records";
import type { DocumentRelay, RecordFrame, RecordStreamCursor, RecordStreamStore } from "pst-sync/relay";
import { createOrderedReceiptIndex, type OrderedIndexReference } from "pst-sync/relay";
import { fingerprint, type Json } from "pst-sync-contracts";
import type { DbClient } from "../../../db/connection.pglite";
import { storage_ordered_records as canonical } from "../../../db/schemas.pg";
import { assertStorageOwnerAdmitted } from "../../../db/storage-admission";
import { indexNodeFilesFor } from "../../../services/extension-storage/index-node-files";
import { applyBoundedOrderedOperation } from "../../../services/extension-storage/ordered-policy";
import {
  collectOrderedReceiptNodes,
  createOrderedManifestCache,
} from "../../../services/extension-storage/ordered-receipts-blobs";
import {
  createRecordStreamReferences,
  type RecordStreamDependencies,
} from "../../../services/extension-storage/record-stream-references";
import { createOrderedCanonicalBatch } from "./ordered-canonical-batch";
import { indexOrderedCheckpoint, stageOrderedCheckpoint } from "./ordered-checkpoint";
import { createOrderedFounding } from "./ordered-founding";
import { type OrderedJournal, withOrderedOwner } from "./ordered-journal";
import { createDisplacedSaves } from "./ordered-move-reauthor";
import { applyOrderedNativeAdmission } from "./ordered-native-apply";
import { applyOrderedNumberPolicy } from "./ordered-number-admission";
import { combineNumberEvents } from "./ordered-number-projection";
import { admissionDecisions, rebaseOrderedProjection } from "./ordered-rebase";
import { coverOrderedReceiptRoot, coversOrderedReceipts } from "./ordered-receipts-covered";
import { createOrderedReceiptResolver } from "./ordered-receipts-resolver";
import { receiptRoots, sameReceiptRoot, saveReceiptRoots } from "./ordered-receipts-state";
import { nextOrderedUpload } from "./ordered-receipts-upload";
import { canonicalRecordPredicate } from "./ordered-record-row";
import { recordOrderedReplaced } from "./ordered-return-review";
import { type OrderedTransaction, orderedOwnerWhere } from "./ordered-sql";
import { applyOrderedStreamFrame, decodeOrderedStreamFrame } from "./ordered-stream-frames";
import { readOrderedPending } from "./ordered-stream-pending";
import { orderedCursor, orderedOwnerJoinedCloud, readOrderedOwner, saveOrderedCursor } from "./ordered-stream-state";
import type { NumberChange } from "./resource-number-repair";
import { hasRetainedRecords } from "./retained-records";

const hasCanonicalRecords = async (tx: OrderedTransaction, owner: StorageOwner) =>
  (
    await tx
      .select({ id: canonical.record_id })
      .from(canonical)
      .where(and(orderedOwnerWhere(canonical, owner), canonicalRecordPredicate(canonical)))
      .limit(1)
  ).length > 0 || (await hasRetainedRecords(tx, owner));

// Once per runtime and owner: later connections reuse the files this pass left in order.
const collectedOwners = new WeakMap<DbClient, Set<string>>();
const collectSavedReceiptNodes = async (db: DbClient, owner: StorageOwner) => {
  const done = collectedOwners.get(db) ?? new Set<string>();
  collectedOwners.set(db, done);
  const key = JSON.stringify([owner.workbenchId, owner.extensionId]);
  if (done.has(key)) return;
  done.add(key);
  // Only reading the roots holds the owner lock; the walk reads file headers outside it.
  await collectOrderedReceiptNodes(indexNodeFilesFor(db), owner, () =>
    withOrderedOwner(db, owner, async (_journal, tx) => {
      const roots = receiptRoots((await readOrderedOwner(tx, owner)).receipt_root);
      return [roots.root, roots.published];
    }),
  ).catch((error: unknown) => {
    // Collection only reclaims space; it must never stop an owner from syncing.
    console.warn("Receipt node collection did not finish; it retries in the next runtime.", error);
  });
};

const notifyChanges = (deps: RecordStreamDependencies, events: NumberChange[] = [], recordIds?: readonly string[]) => {
  if (!recordIds || recordIds.length) deps.changed(recordIds);
  deps.numbersChanged?.(combineNumberEvents(events));
};

/** Reconciles the queue, then stages a whole checkpoint or holds a first founding to stage it in pages. */
const draftCheckpoint = async (
  journal: OrderedJournal,
  tx: OrderedTransaction,
  owner: StorageOwner,
  index: ReturnType<typeof createOrderedReceiptIndex>,
  founding: ReturnType<typeof createOrderedFounding>,
  found?: boolean,
) => {
  founding.release();
  const row = await readOrderedOwner(tx, owner);
  found ??= !orderedCursor(row).joined;
  const { root, published } = receiptRoots(row.receipt_root);
  const resolver = createOrderedReceiptResolver(journal, root, index, published);
  const epoch = found ? crypto.randomUUID() : row.epoch!;
  if (found) await rebaseOrderedProjection(journal, tx, owner, await resolver.reconcilePending(epoch));
  const whole = !found || orderedOwnerJoinedCloud(row);
  if (!whole) await founding.hold(tx);
  const stage = whole
    ? await stageOrderedCheckpoint(journal, tx, owner, epoch, found, resolver.probeDependency)
    : undefined;
  return { stage, epoch, root, published };
};

/** Tail admissions follow the checkpoint in relay order; unreadable frames stay set aside whole. */
const withTailFrames = async (remote: Map<string, Uint8Array[]>, tail: (RecordFrame | null)[]) => {
  const incoming = new Map(remote);
  const rejectedFrames: number[] = [];
  for (const [position, frame] of tail.entries()) {
    if (!frame || !(await decodeOrderedStreamFrame(frame))) {
      rejectedFrames.push(position);
      continue;
    }
    for (const record of frame.records)
      incoming.set(record.recordId, [...(incoming.get(record.recordId) ?? []), record.bytes]);
  }
  return { incoming, rejectedFrames };
};

export const createOrderedStreamStore = (
  db: DbClient,
  owner: StorageOwner,
  deps: RecordStreamDependencies & { statistics: { record(count: number): void } },
) => {
  const references = createRecordStreamReferences(owner, deps);
  let index: ReturnType<typeof createOrderedReceiptIndex> | undefined;
  let cache: ReturnType<typeof createOrderedManifestCache> | undefined;
  let connected: DocumentRelay | undefined;
  const receiptIndex = () => {
    if (!index) throw new Error("Ordered receipt transport has not connected");
    return index;
  };
  const run = <T>(action: (journal: OrderedJournal, tx: OrderedTransaction) => Promise<T>) =>
    withOrderedOwner(db, owner, action);
  const displaced = createDisplacedSaves(owner);
  const notify = (events?: NumberChange[], recordIds?: readonly string[]) => notifyChanges(deps, events, recordIds);
  const applyAdmission = async (
    journal: OrderedJournal,
    tx: OrderedTransaction,
    admission: OrderedAdmission,
    epoch: string,
    root?: OrderedIndexReference | null,
  ) => {
    if (admission.epoch !== epoch) throw new Error("A save belongs to another order epoch");
    const retained = root === undefined ? receiptRoots((await readOrderedOwner(tx, owner)).receipt_root).root : root;
    const resolver = createOrderedReceiptResolver(journal, retained, receiptIndex());
    const previous = await resolver.admission(admission);
    const operation = admission.operation;
    const before = await journal.canonical(operation.edits.map((edit) => edit.recordId));
    const applied = await applyBoundedOrderedOperation(
      before,
      operation,
      epoch,
      previous,
      await admissionDecisions(journal, admission),
    );
    await recordOrderedReplaced(journal, tx, owner, operation, applied.skipped);
    const result = await applyOrderedNumberPolicy(tx, owner, operation, epoch, applied, !!previous);
    await displaced.note(journal, tx, operation, result.decision, applied.skipped);
    await journal.saveCanonical(result.records);
    await journal.recordDecision(result.decision, await fingerprint(admission as unknown as Json));
    return [
      ...new Set([...operation.edits.map((edit) => edit.recordId), ...result.records.map((record) => record.recordId)]),
    ];
  };
  const mergeIn = (
    journal: OrderedJournal,
    tx: OrderedTransaction,
    remote: Map<string, Uint8Array[]>,
    cursor: RecordStreamCursor,
  ) => displaced.adopt({ journal, tx, owner, index: receiptIndex(), remote, cursor, applyAdmission, applyNative });
  const applyNative = (
    journal: OrderedJournal,
    tx: OrderedTransaction,
    admission: OrderedAdmission,
    epoch: string,
    root?: OrderedIndexReference | null,
  ) => applyOrderedNativeAdmission({ journal, tx, owner, admission, epoch, root, index: receiptIndex() });
  let staged: Awaited<ReturnType<typeof indexOrderedCheckpoint>> | undefined;
  const founding = createOrderedFounding(db, owner, run, receiptIndex);
  return {
    recordFormat: "ordered" as const,
    references,
    async connect(space: SyncSpace, relay: DocumentRelay) {
      assertStorageOwnerAdmitted(db, owner);
      if (connected === relay) return;
      if (!relay.manifestBlobs) throw new Error("Ordered receipts require relay manifest graph support");
      // Before the receipt index exists nothing writes receipt nodes, so the saved roots are the only roots.
      if (!index) await collectSavedReceiptNodes(db, owner);
      cache = createOrderedManifestCache(indexNodeFilesFor(db), owner, "receipts", space, await relay.manifestBlobs());
      index = createOrderedReceiptIndex({ space, blobs: cache.blobs });
      connected = relay;
    },
    open: () => {
      founding.reset();
      return run(async (_journal, tx) => orderedCursor(await readOrderedOwner(tx, owner)));
    },
    /** A state whose receipts this device lacks covers saves its canonical records do not reflect. */
    coversReceipts: (root: OrderedIndexReference | null) =>
      run((journal, tx) => coversOrderedReceipts(journal, tx, owner, receiptIndex(), root)),
    checkpointPending: () =>
      run(async (_journal, tx) => {
        const roots = receiptRoots((await readOrderedOwner(tx, owner)).receipt_root);
        return !sameReceiptRoot(roots.root, roots.published);
      }),
    async apply(frames: (RecordFrame | null)[], cursor: RecordStreamCursor) {
      const result = await run(async (journal, tx) => {
        const row = await readOrderedOwner(tx, owner);
        const { epoch } = row;
        if (!epoch) throw new Error("An ordered stream has no epoch");
        const root = receiptRoots(row.receipt_root).root;
        const changed = new Set<string>();
        const rejected: number[] = [];
        const batch = owner.extensionId === coreOwnerId ? undefined : createOrderedCanonicalBatch(journal);
        const group: typeof applyAdmission = async (journal, tx, admission, epoch) => {
          if (admission.operation.edits.some((edit) => edit.texts?.length)) {
            await batch?.flush();
            return applyAdmission(journal, tx, admission, epoch, root);
          }
          return applyAdmission(batch?.journal ?? journal, tx, admission, epoch, root);
        };
        const native: typeof applyNative = async (journal, tx, admission, epoch) => {
          await batch?.flush();
          return applyNative(journal, tx, admission, epoch, root);
        };
        for (const [position, frame] of frames.entries()) {
          const entries = await decodeOrderedStreamFrame(frame);
          if (!entries) rejected.push(position);
          else {
            for (const id of await applyOrderedStreamFrame(journal, tx, entries, epoch, group, native)) changed.add(id);
          }
        }
        await batch?.flush();
        await displaced.reauthor(journal, tx, changed);
        const saved = await rebaseOrderedProjection(journal, tx, owner, [...changed]);
        const next = await coverOrderedReceiptRoot(journal, tx, owner, receiptIndex(), {
          ...cursor,
          skipped: cursor.skipped || rejected.length > 0,
        });
        await saveOrderedCursor(tx, owner, next);
        return { ...saved, rejected, cursor: next };
      });
      if (result.projected) deps.statistics.record(result.projected);
      notify(result.events, result.recordIds);
      return { rejected: result.rejected, cursor: result.cursor };
    },
    async merge(
      remote: Map<string, Uint8Array[]>,
      _mode: "adopt" | "repair",
      cursor: RecordStreamCursor,
      tail: (RecordFrame | null)[] = [],
    ) {
      founding.release();
      const { incoming, rejectedFrames } = await withTailFrames(remote, tail);
      const result = await run((journal, tx) =>
        mergeIn(journal, tx, incoming, { ...cursor, skipped: cursor.skipped || rejectedFrames.length > 0 }),
      );
      notify(result.events, result.recordIds);
      return { rejected: result.rejected, rejectedFrames, cursor: result.cursor };
    },
    outbox: (limit: number) => run((journal, tx) => nextOrderedUpload(journal, tx, owner, receiptIndex(), limit)),
    sent: (sequence: number, included = [sequence]) =>
      run(async (journal, tx) => {
        const { epoch } = await readOrderedOwner(tx, owner);
        if (!epoch) throw new Error("Delivery requires an admitted order");
        await journal.deliveredSequences(included, epoch);
      }),
    async snapshot(options?: { found: boolean; relayEmpty?: boolean }) {
      const draft = await run((journal, tx) =>
        draftCheckpoint(journal, tx, owner, receiptIndex(), founding, options?.found),
      );
      const stage = draft.stage ?? (await founding.stage(draft.epoch, draft.root, draft.published));
      if (stage.found && draft.root) {
        if (!options?.relayEmpty) throw new Error("Rebuilding a receipt graph requires confirmed relay loss");
        await cache!.replay(draft.root);
      }
      staged = await indexOrderedCheckpoint(stage, receiptIndex(), draft.root);
      return staged;
    },
    async published(cursor: RecordStreamCursor, _outbox: number) {
      if (!staged) throw new Error("No staged checkpoint");
      const snapshot = staged;
      staged = undefined;
      const own = await founding.publish(snapshot, cursor);
      if (own) return own;
      const saved = await run(async (journal, tx) => {
        const current = await readOrderedOwner(tx, owner);
        if (!snapshot.found && current.epoch === snapshot.epoch && current.after > snapshot.base.after) {
          const roots = receiptRoots(current.receipt_root);
          const root = await receiptIndex().merge(snapshot.root, roots.root);
          await saveReceiptRoots(tx, owner, { version: 1, root, published: snapshot.root, stateId: cursor.stateId });
          const next = {
            ...cursor,
            after: current.after,
            pendingBytes: Math.max(0, current.pending_bytes - snapshot.base.pendingBytes),
            receiptRoot: snapshot.root,
            receiptStateId: cursor.stateId,
          };
          await saveOrderedCursor(tx, owner, next);
          await journal.markIndexed(snapshot.receipts);
          return { cursor: next, events: [] as NumberChange[], recordIds: [] as string[] };
        }
        const remote = new Map(snapshot.records.map((record) => [record.recordId, [record.bytes]]));
        const result = await mergeIn(journal, tx, remote, cursor);
        for (const included of snapshot.native) await journal.completeNative(included.operation, included.state);
        await journal.markIndexed(snapshot.receipts);
        return { cursor: result.cursor, events: result.events, recordIds: result.recordIds };
      });
      notify(saved.events, saved.recordIds);
      return saved.cursor;
    },
    async discard() {
      staged = undefined;
      founding.release();
    },
    hasRecords: () =>
      run(
        async (journal, tx) =>
          (await journal.pending({ limit: 1 })).length > 0 || (await hasCanonicalRecords(tx, owner)),
      ),
    async pending() {
      const pending = await readOrderedPending(db, owner);
      if (pending !== undefined) return pending;
      // Initialize an owner that has not stored any records yet.
      return run(async (_journal, tx) => (await readOrderedPending(tx, owner)) ?? false);
    },
  } satisfies RecordStreamStore;
};
