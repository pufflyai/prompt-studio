import { and, eq, sql } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import type { OrderedReceipt } from "pst-sync/relay";
import type { OperationReceipt } from "../../db/schemas/storage-ordered-records";
import { storage_ordered_operations as operations } from "../../db/schemas.pg";
import { isSqlite } from "../../db/sqlite/driver";
import { operationIndexedAt, operationReceipt, operationReceiptsIndexed, receiptAt } from "./ordered-receipt-values";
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
    if (isSqlite(tx)) {
      const result = await tx.execute<{
        epoch: string;
        operation_id: string;
        fingerprint: string;
        receipt: string;
      }>(sql`
        SELECT fact.key AS epoch,o.operation_id,o.fingerprint,fact.value AS receipt
        FROM operations o JOIN json_each(o.receipt) fact
        WHERE o.owner_id=${storageOwnerKey(owner)} AND (NOT o.receipt_indexed OR o.indexed_at IS NULL)
        AND (NOT json_extract(fact.value,'$.indexed') OR json_type(fact.value,'$.indexedAt') IS NULL)
        ${after ? sql`AND (o.operation_id,fact.key)>(${after.operationId},${after.epoch})` : sql``}
        ORDER BY o.operation_id,fact.key LIMIT ${limit}`);
      return result.rows.map((row) => {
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
    }
    // Internal cursors seek operation first, then epoch. Limit identities before
    // expanding their maps so each page never sorts the owner's entire dirty history.
    const result = await tx.execute<{
      epoch: string;
      operation_id: string;
      fingerprint: string;
      receipt: OperationReceipt;
    }>(sql`WITH candidates AS MATERIALIZED (
      SELECT operation_id,fingerprint,receipt FROM operations
      WHERE owner_id=${storageOwnerKey(owner)} AND (receipt_indexed=false OR (indexed_at IS NULL AND receipt<>'{}'::jsonb))
        ${
          after
            ? sql`AND operation_id>=${after.operationId}
          AND (operation_id>${after.operationId} OR EXISTS (
            SELECT 1 FROM jsonb_each(receipt) r(key,value)
            WHERE r.key>${after.epoch} AND (r.value->>'indexed'='false' OR NOT (r.value ? 'indexedAt'))))`
            : sql``
        }
      ORDER BY operation_id LIMIT ${limit}
    ) SELECT fact.key AS epoch,o.operation_id,o.fingerprint,fact.value AS receipt
      FROM candidates o CROSS JOIN LATERAL (
        SELECT key,value FROM jsonb_each(o.receipt) r(key,value)
        WHERE (r.value->>'indexed'='false' OR NOT (r.value ? 'indexedAt'))
          ${after ? sql`AND (o.operation_id>${after.operationId} OR r.key>${after.epoch})` : sql``}
        ORDER BY key LIMIT ${limit}
      ) fact
      ORDER BY o.operation_id,fact.key LIMIT ${limit}`);
    return result.rows.map((row) => ({
      decision: {
        epoch: row.epoch,
        operationId: row.operation_id,
        fingerprint: row.fingerprint,
        state: row.receipt.state,
      },
      admissionFingerprint: row.receipt.admissionFingerprint,
    }));
  },
  async markIndexed(covered: OrderedReceipt[]) {
    const indexedAt = new Date().toISOString();
    if (isSqlite(tx)) {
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
          .set({ receipt, receipt_indexed: operationReceiptsIndexed(receipt), indexed_at: operationIndexedAt(receipt) })
          .where(where);
      }
      return;
    }
    for (let offset = 0; offset < covered.length; offset += 100) {
      const page = covered.slice(offset, offset + 100);
      await tx.execute(sql`WITH covered AS (
        SELECT o.owner_id,o.operation_id,jsonb_object_agg(f.epoch,
          (o.receipt->f.epoch) || jsonb_build_object('indexed',true,'indexedAt',coalesce(o.receipt->f.epoch->>'indexedAt',${indexedAt}::text))) AS receipt
        FROM operations o JOIN jsonb_to_recordset(${JSON.stringify(
          page.map((entry) => ({
            operation_id: entry.decision.operationId,
            epoch: entry.decision.epoch,
            fingerprint: entry.decision.fingerprint,
            state: entry.decision.state,
            admission_fingerprint: entry.admissionFingerprint,
          })),
        )}::jsonb) AS f(operation_id text,epoch text,fingerprint text,state text,admission_fingerprint text)
          ON o.operation_id=f.operation_id
        WHERE o.owner_id=${storageOwnerKey(owner)}
          AND o.fingerprint=f.fingerprint AND o.receipt->f.epoch->>'state'=f.state
          AND (o.receipt->f.epoch->>'indexed'='false' OR NOT (o.receipt->f.epoch ? 'indexedAt'))
          AND o.receipt->f.epoch->>'admissionFingerprint'=f.admission_fingerprint
        GROUP BY o.owner_id,o.operation_id
      ) UPDATE operations o SET receipt=o.receipt || c.receipt,
        receipt_indexed=NOT EXISTS (SELECT 1 FROM jsonb_each(o.receipt || c.receipt) fact(key,value)
          WHERE fact.value->>'indexed'='false'),
        indexed_at=CASE WHEN NOT EXISTS (SELECT 1 FROM jsonb_each(o.receipt || c.receipt) fact(key,value)
          WHERE fact.value->>'indexed'='false' OR NOT (fact.value ? 'indexedAt'))
          THEN (SELECT max((fact.value->>'indexedAt')::timestamptz) FROM jsonb_each(o.receipt || c.receipt) fact(key,value)) ELSE NULL END
        FROM covered c WHERE o.owner_id=c.owner_id AND o.operation_id=c.operation_id`);
    }
  },
});
