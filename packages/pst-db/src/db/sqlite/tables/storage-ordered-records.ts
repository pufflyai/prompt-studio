import { sql } from "drizzle-orm";
import { foreignKey, index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";
import { owners } from "./owners";
import { bytes, isoTimestamp } from "./types";

const owner = () => ({
  owner_id: integer("owner_id").notNull(),
});

export interface OperationReceipt {
  state: "accepted" | "refused";
  admissionFingerprint: string;
  indexed: boolean;
  /** Private proof time; older indexed flags alone do not authorize SQL pruning. */
  indexedAt?: string;
}
export type OperationReceipts = Record<string, OperationReceipt>;

/** Immutable authored identity, pending membership and exact per-epoch decision cache.
 * Receipt collection must preserve rooted retry facts; pending envelopes never expire. */
export const operations = sqliteTable(
  "operations",
  {
    ...owner(),
    operation_id: text("operation_id").notNull(),
    fingerprint: text("fingerprint").notNull(),
    local_sequence: integer("local_sequence").primaryKey({ autoIncrement: true }),
    request_fingerprint: text("request_fingerprint"),
    envelope: bytes("envelope"),
    admission_epoch: text("admission_epoch"),
    admission: bytes("admission"),
    admission_fingerprint: text("admission_fingerprint"),
    delivered: integer("delivered", { mode: "boolean" }).notNull().default(false),
    settled_epoch: text("settled_epoch"),
    touches: text("touches", { mode: "json" }).$type<string[]>().notNull().default([]),
    /** Last selected foreign dependency epoch; historical receipts remain independently immutable. */
    receipt_epoch: text("receipt_epoch"),
    receipt: text("receipt", { mode: "json" }).$type<OperationReceipts>().notNull().default({}),
    /** Seven-day retention starts only when every exact receipt has committed index coverage. */
    indexed_at: isoTimestamp("indexed_at"),
  },
  (table) => [
    unique().on(table.owner_id, table.operation_id),
    index("operations_pending_idx")
      .on(table.owner_id, table.local_sequence)
      .where(sql`${table.envelope} IS NOT NULL AND ${table.settled_epoch} IS NULL`),
    index("operations_unindexed_idx")
      .on(table.owner_id, table.operation_id)
      .where(sql`(${table.indexed_at} IS NULL AND ${table.receipt} <> '{}')`),
    index("operations_retention_idx")
      .on(table.owner_id, table.indexed_at)
      .where(sql`${table.indexed_at} IS NOT NULL AND ${table.envelope} IS NULL`),
    foreignKey({ columns: [table.owner_id], foreignColumns: [owners.id] }).onDelete("cascade"),
  ],
);
