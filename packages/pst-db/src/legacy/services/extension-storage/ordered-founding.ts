import { and, isNotNull, isNull, sql } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import type { OrderedRecord } from "pst-sync/records";
import type {
  createOrderedReceiptIndex,
  OrderedIndexReference,
  OrderedReceipt,
  RecordStreamCursor,
} from "pst-sync/relay";
import type { DbClient } from "../../../db/connection.pglite";
import { storage_ordered_operations as operations } from "../../../db/schemas.pg";
import {
  holdLocalSettlement,
  localSettlementHeld,
  releaseLocalSettlement,
} from "../../../services/extension-storage/ordered-settlement-hold";
import { type indexOrderedCheckpoint, stageOrderedCheckpoint } from "./ordered-checkpoint";
import { canonicalRecordPage, retainedCheckpointRecords } from "./ordered-checkpoint-records";
import type { OrderedJournal } from "./ordered-journal";
import { createOrderedReceiptResolver } from "./ordered-receipts-resolver";
import { saveReceiptRoots } from "./ordered-receipts-state";
import { type OrderedTransaction, orderedOwnerWhere } from "./ordered-sql";
import { orderedOwnerJoinedCloud, readOrderedOwner, saveOrderedCursor } from "./ordered-stream-state";

type Run = <T>(action: (journal: OrderedJournal, tx: OrderedTransaction) => Promise<T>) => Promise<T>;
type Staged = Awaited<ReturnType<typeof indexOrderedCheckpoint>>;

const pageSize = 500;
// PGlite answers queries as microtasks; a timer turn lets requests, other owners and quit run.
const nextTurn = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Reads a held owner's founding base in short transactions instead of one owner-wide lock. */
const readFoundingBase = async (run: Run, owner: StorageOwner) => {
  const records = new Map<string, OrderedRecord>();
  let after: string | undefined;
  while (true) {
    const page = await run((_journal, tx) => canonicalRecordPage(tx, owner, after, pageSize));
    for (const [id, record] of page.records) records.set(id, record);
    if (page.last === undefined) break;
    after = page.last;
    await nextTurn();
  }
  for (const [id, record] of await run((_journal, tx) => retainedCheckpointRecords(tx, owner, records)))
    records.set(id, record);
  const receipts: OrderedReceipt[] = [];
  let receipt: { epoch: string; operationId: string } | undefined;
  while (true) {
    const page = await run((journal) => journal.unindexed({ after: receipt, limit: pageSize }));
    if (!page.length) break;
    receipts.push(...page);
    receipt = page.at(-1)!.decision;
    await nextTurn();
  }
  return { records, receipts };
};

/**
 * A founding state staged from this device's own canonical records, without a pending prefix and under an
 * unbroken hold, already equals canonical state. Publishing it only admits the order; it needs no adoption.
 * Undefined when the owner changed since staging, so the caller adopts the state instead.
 */
const publishOwnFounding = async (
  tx: OrderedTransaction,
  owner: StorageOwner,
  snapshot: Staged,
  cursor: RecordStreamCursor,
) => {
  const current = await readOrderedOwner(tx, owner);
  if (orderedOwnerJoinedCloud(current) || current.epoch !== snapshot.localEpoch) return;
  await saveReceiptRoots(tx, owner, {
    version: 1,
    root: snapshot.root,
    published: snapshot.root,
    stateId: cursor.stateId,
  });
  await saveOrderedCursor(tx, owner, cursor, snapshot.epoch);
  return { ...cursor, receiptRoot: snapshot.root, receiptStateId: cursor.stateId };
};

/**
 * The first founding upload of a never-joined owner (ADR 0137). Its base is read in pages and its publication
 * commits in one short transaction, so other owners and project reads keep running meanwhile.
 */
export const createOrderedFounding = (
  db: DbClient,
  owner: StorageOwner,
  run: Run,
  index: () => ReturnType<typeof createOrderedReceiptIndex>,
) => {
  let hold: symbol | undefined;
  // The last save pending at the hold; local sequences only grow, so later saves stay pending and upload after it.
  let through = 0;
  const release = () => {
    if (hold) releaseLocalSettlement(db, owner, hold);
    hold = undefined;
  };
  return {
    /**
     * A hold that outlives a failed upload ends with the next snapshot, pass or adoption. Adoption,
     * including after a lost founding race, settles the held saves before comparing them.
     */
    release,
    /** A new sync pass has no founding upload in flight, including one an earlier pass abandoned. */
    reset: () => {
      releaseLocalSettlement(db, owner);
      hold = undefined;
    },
    /** Inside the staging transaction, so no save settles between the reconciled queue and the hold. */
    async hold(tx: OrderedTransaction) {
      hold = holdLocalSettlement(db, owner);
      const [row] = await tx
        .select({ last: sql<string | null>`max(${operations.local_sequence})` })
        .from(operations)
        .where(
          and(orderedOwnerWhere(operations, owner), isNotNull(operations.envelope), isNull(operations.settled_epoch)),
        );
      through = Number(row?.last ?? 0);
    },
    async stage(epoch: string, root: OrderedIndexReference | null, published: OrderedIndexReference | null) {
      const token = hold;
      try {
        const base = await readFoundingBase(run, owner);
        return await run((journal, tx) => {
          const resolver = createOrderedReceiptResolver(journal, root, index(), published);
          // Another pass may have ended the hold and let saves settle between pages; read the base whole then.
          const held = token && localSettlementHeld(db, owner, token) ? { ...base, through } : undefined;
          return stageOrderedCheckpoint(journal, tx, owner, epoch, true, resolver.probeDependency, held);
        });
      } catch (error) {
        release();
        throw error;
      }
    },
    /** Undefined when the published state needs adoption: it holds a pending prefix or the hold ended. */
    async publish(snapshot: Staged, cursor: RecordStreamCursor) {
      const token = hold;
      let published: RecordStreamCursor | undefined;
      try {
        if (token && !snapshot.outbox && !snapshot.native.length)
          published = await run((_journal, tx) =>
            localSettlementHeld(db, owner, token)
              ? publishOwnFounding(tx, owner, snapshot, cursor)
              : Promise.resolve(undefined),
          );
      } finally {
        // Held saves now upload after the state, or settle before adoption compares them with it.
        release();
      }
      if (!published) return;
      // Receipt bookkeeping only: an interrupted pass appends these covered receipts to its root again.
      for (let offset = 0; offset < snapshot.receipts.length; offset += pageSize) {
        await run((journal) => journal.markIndexed(snapshot.receipts.slice(offset, offset + pageSize)));
        await nextTurn();
      }
      return published;
    },
  };
};
