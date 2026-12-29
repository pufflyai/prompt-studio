import { and, eq, isNotNull, like } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import {
  forwardDisplacedSave,
  type OrderedDecision,
  type OrderedOperation,
  type OrderedSkip,
  planCatchUpMoves,
  prepareCatchUpMoves,
} from "pst-sync/records";
import { records as current } from "../../../db/schemas.pg";
import type { OrderedJournal } from "./ordered-journal";
import { rememberMoveOrigins, takeMoveOrigins } from "./ordered-move-lineage";
import { rememberOrderedTextGeneration } from "./ordered-native-recovery";
import { rebaseOrderedProjection } from "./ordered-rebase";
import { adoptOrderedCheckpoint } from "./ordered-receipts-adoption";
import type { OrderedTransaction } from "./ordered-sql";
import { orderedOwnerWhere } from "./ordered-sql";
import { listProjectedRecords } from "./record-point-queries";

/** Every live collection marker; a sync that changed an unknown set of records checks all moved collections. */
const collectionMarkers = async (tx: OrderedTransaction, owner: StorageOwner) =>
  (
    await tx
      .select({ id: current.record_id })
      .from(current)
      .where(
        and(
          orderedOwnerWhere(current, owner),
          isNotNull(current.revision),
          eq(current.deleted, false),
          like(current.record_id, '%,"collection-moved",%'),
        ),
      )
  ).map((row) => row.id);

/** This device's saves still waiting for relay order, before a checkpoint settles them. */
const pendingOwnOperations = async (journal: OrderedJournal) => {
  const operations: OrderedOperation[] = [];
  for (let after = 0; ; ) {
    const page = await journal.pending({ after });
    if (!page.length) return operations;
    operations.push(...page.map((local) => local.operation));
    after = page.at(-1)!.sequence;
  }
};

/** This device's own save that relay order refused or partly skipped, checked for moved items. */
interface DecidedOwnSave {
  operation: OrderedOperation;
  refused: boolean;
  skipped: Set<string>;
}

const noteCheckpointDisplacement = async (
  journal: OrderedJournal,
  operation: OrderedOperation,
  saves: DecidedOwnSave[],
) => {
  const records = await journal.canonical(operation.edits.map((edit) => edit.recordId));
  const displaced = operation.edits.filter((edit) => {
    const record = records.get(edit.recordId);
    return record?.deleted && record.lifetime.includes('"move:') && edit.recordId.includes(',"collection",');
  });
  if (displaced.length) {
    const dropped = operation.edits.some((edit) => edit.texts?.length) ? displaced : operation.edits;
    saves.push({ operation, refused: false, skipped: new Set(dropped.map((edit) => edit.recordId)) });
  }
};

/**
 * Per stream store. While frames apply, remember this device's own decided saves for that
 * transaction. Afterwards, forward the ones a collection move displaced and move old collection
 * items that are still live although their collection moved. A rolled-back transaction leaves no notes.
 */
export const createDisplacedSaves = (owner: StorageOwner) => {
  const notes = new WeakMap<OrderedTransaction, DecidedOwnSave[]>();
  const settle = async (journal: OrderedJournal, tx: OrderedTransaction, changed: Iterable<string> | undefined) => {
    const decided = notes.get(tx) ?? [];
    notes.delete(tx);
    const canonical = (ids: string[]) => journal.canonical(ids);
    const views = async (ids: string[]) => (await rebaseOrderedProjection(journal, tx, owner, ids)).views;
    const markers = async () => [...(await journal.canonical(await collectionMarkers(tx, owner))).values()];
    const refusedMove = async (operationId: string) => (await journal.outcome(operationId))?.state === "refused";
    const queued = new Set<string>();
    const queue = async (next: { operation: OrderedOperation; identity: string }) => {
      await rememberOrderedTextGeneration(tx, owner, next.operation);
      await journal.queue(next.operation, next.identity);
      for (const edit of next.operation.edits) queued.add(edit.recordId);
    };
    for (const save of decided) {
      const origins = await takeMoveOrigins(tx, owner, save.operation.operationId);
      const next = await forwardDisplacedSave({
        ...save,
        canonical,
        views,
        markers,
        refusedMove,
        receipt: async (id, epoch) => (await journal.cachedDecision(id, epoch)) ?? undefined,
        requestIdentity: async (id) => (await journal.requestIdentity(id)) ?? undefined,
        origins,
      });
      if (next) await queue(next);
    }
    const list = async (prefix: string) =>
      (await listProjectedRecords(tx, owner, prefix)).map((record) => record.recordId);
    // Unknown changes cover every record, so every moved collection is checked whole.
    const touched = changed ?? (await collectionMarkers(tx, owner));
    for (const next of await prepareCatchUpMoves(await planCatchUpMoves({ changed: touched, canonical, list }), views))
      await queue(next);
    return queued;
  };
  return {
    note: async (
      journal: OrderedJournal,
      tx: OrderedTransaction,
      operation: OrderedOperation,
      decision: OrderedDecision,
      skipped: OrderedSkip[],
    ) => {
      const refused = decision.state === "refused";
      if (!(refused || skipped.length) || !(await journal.requestIdentity(operation.operationId))) return;
      if (refused && operation.operationId.startsWith("move:"))
        await rememberMoveOrigins(journal, tx, owner, operation);
      const saves = notes.get(tx) ?? [];
      saves.push({ operation, refused, skipped: new Set(skipped.map((skip) => skip.recordId)) });
      notes.set(tx, saves);
    },
    reauthor: async (journal: OrderedJournal, tx: OrderedTransaction, changed: Set<string>) => {
      for (const id of await settle(journal, tx, [...changed])) changed.add(id);
    },
    adopt: async (input: Parameters<typeof adoptOrderedCheckpoint>[0]) => {
      // A checkpoint settles pending saves without the stream path, so note its refusals here.
      const pending = await pendingOwnOperations(input.journal);
      const merged = await adoptOrderedCheckpoint(input);
      // Merge tail decisions and compacted receipts in the original journal order.
      const tail = new Map((notes.get(input.tx) ?? []).map((save) => [save.operation.operationId, save]));
      const saves: DecidedOwnSave[] = [];
      for (const operation of pending) {
        const outcome = await input.journal.outcome(operation.operationId);
        if (!outcome) continue;
        if (outcome.state === "refused" && operation.operationId.startsWith("move:"))
          await rememberMoveOrigins(input.journal, input.tx, owner, operation, pending);
        const noted = tail.get(operation.operationId);
        if (noted) {
          saves.push(noted);
          tail.delete(operation.operationId);
          continue;
        }
        if (outcome.state === "refused") {
          saves.push({ operation, refused: true, skipped: new Set() });
        } else {
          // A checkpoint receipt records acceptance but omits per-edit skips. A move tombstone
          // identifies a displaced address; the original path bases still fence later writes.
          await noteCheckpointDisplacement(input.journal, operation, saves);
        }
      }
      notes.set(input.tx, [...saves, ...tail.values()]);
      const queued = await settle(input.journal, input.tx, merged.recordIds);
      if (!queued.size) return merged;
      const saved = await rebaseOrderedProjection(input.journal, input.tx, owner, [...queued]);
      // Unknown record IDs already mean every record changed.
      return { ...merged, recordIds: merged.recordIds && [...new Set([...merged.recordIds, ...saved.recordIds])] };
    },
  };
};
