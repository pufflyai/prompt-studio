import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

import type { NativeRecordSources } from "pst-sync/records";
import type { Json, StorageRecord } from "pst-sync-contracts";
import { owners } from "./owners";
import { bytes } from "./types";

const ownerColumns = () => ({
  owner_id: integer("owner_id")
    .notNull()
    .references(() => owners.id, { onDelete: "cascade" }),
});

export const records = sqliteTable(
  "records",
  {
    ...ownerColumns(),
    record_id: text("record_id").notNull(),
    deleted: integer("deleted", { mode: "boolean" }).notNull(),
    value: text("value", { mode: "json" }).$type<StorageRecord["value"]>(),
    query_values: text("query_values", { mode: "json" })
      .$type<Record<string, Record<string, import("pst-sync-contracts").Json>>>()
      .notNull()
      .default({}),
    asset: text("asset", { mode: "json" }).$type<StorageRecord["asset"]>(),
    shared: text("shared", { mode: "json" }).$type<StorageRecord["shared"]>(),
    native_sources: text("native_sources", { mode: "json" }).$type<NativeRecordSources>().notNull().default({}),
    native_versions: text("native_versions", { mode: "json" }).$type<Record<string, string>>().notNull().default({}),
    record_lifetime: text("record_lifetime").notNull().default(""),
    /** NULL means canonical-only state that has not been published to queries. */
    revision: text("revision"),
    meta: text("meta", { mode: "json" }).$type<Json>(),
    /** Confirmed state only while pending operations touch this row. */
    base: bytes("base"),
  },
  (table) => [primaryKey({ columns: [table.owner_id, table.record_id] })],
);
