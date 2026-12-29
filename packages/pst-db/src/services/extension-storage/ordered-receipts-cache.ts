import { and, eq, sql } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import type { OrderedReceipt } from "pst-sync/relay";
import { operations } from "../../db/sqlite/tables";
import type { OperationReceipt } from "../../db/sqlite/tables/storage-ordered-records";
import { operationIndexedAt, operationReceipt, receiptAt } from "./ordered-receipt-values";
import { type OrderedTransaction, orderedOwnerWhere } from "./ordered-sql";
import type { RetainedOperation } from "./retained-operations";
import { storageOwnerKey } from "./storage-owner-key";

export const createOrderedReceiptCache = (
  tx: OrderedTransaction,
  owner: StorageOwner,
  retained: (id: string) => Promise<RetainedOperation | undefined>,
) => ({
  async cachedReceipt(operationId: string, epoch: string): Promise<OrderedReceipt | undefined> {
    const [row] = await tx
      .select({
        receipt: receiptAt(epoch),
        fingerprint: operations.fingerprint,
      })
      .from(operations)
      .where(and(orderedOwnerWhere(operations, owner), eq(operations.operation_id, operationId)));
    const saved = row?.receipt ? undefined : await retained(operationId);
    if (saved && row && saved.fingerprint !== row.fingerprint) throw new Error("Retained operation identity changed");
    const receipt = row?.receipt ?? (saved ? operationReceipt(saved.receipt, epoch) : undefined);
    if (!receipt) return;
    return {
      decision: { epoch, operationId, fingerprint: row?.fingerprint ?? saved!.fingerprint, state: receipt.state },
      admissionFingerprint: receipt.admissionFingerprint,
    };
  },
  async unindexed(
    options: { after?: { epoch: string; operationId: string }; limit?: number } = {},
  ): Promise<OrderedReceipt[]> {
    const after = options.after;
    const limit = options.limit ?? 100;
    const result = await tx.all<{
      epoch: string;
      operation_id: string;
      fingerprint: string;
      receipt: string;
    }>(sql`
        SELECT fact.key AS epoch,o.operation_id,o.fingerprint,fact.value AS receipt
        FROM operations o JOIN json_each(o.receipt) fact
        WHERE o.owner_id=${storageOwnerKey(owner)} AND o.indexed_at IS NULL AND o.receipt <> '{}'
        AND (NOT json_extract(fact.value,'$.indexed') OR json_type(fact.value,'$.indexedAt') IS NULL)
        ${after ? sql`AND (o.operation_id,fact.key)>(${after.operationId},${after.epoch})` : sql``}
        ORDER BY o.operation_id,fact.key LIMIT ${limit}`);
    return result.map((row) => {
      const receipt: OperationReceipt = JSON.parse(row.receipt);
      return {
        decision: {
          epoch: row.epoch,
          operationId: row.operation_id,
          fingerprint: row.fingerprint,
          state: receipt.state,
        },
        admissionFingerprint: receipt.admissionFingerprint,
      };
    });
  },
  async markIndexed(covered: OrderedReceipt[]) {
    const indexedAt = new Date().toISOString();
    for (const { decision, admissionFingerprint } of covered) {
      const where = and(
        orderedOwnerWhere(operations, owner),
        eq(operations.operation_id, decision.operationId),
        eq(operations.fingerprint, decision.fingerprint),
      );
      const [row] = await tx.select({ receipt: operations.receipt }).from(operations).where(where);
      if (!row) continue;
      const fact = operationReceipt(row.receipt, decision.epoch);
      if (
        !fact ||
        fact.state !== decision.state ||
        fact.admissionFingerprint !== admissionFingerprint ||
        (fact.indexed && fact.indexedAt)
      )
        continue;
      const receipt = {
        ...row.receipt,
        [decision.epoch]: { ...fact, indexed: true, indexedAt: fact.indexedAt ?? indexedAt },
      };
      await tx
        .update(operations)
        .set({ receipt, indexed_at: operationIndexedAt(receipt) })
        .where(where);
    }
  },
});
