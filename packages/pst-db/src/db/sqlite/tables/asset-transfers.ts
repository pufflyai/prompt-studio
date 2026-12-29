import { integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

import type { AssetReference } from "pst-api-contracts";
import { owners } from "./owners";
import { isoTimestamp } from "./types";

export const assetTransfers = sqliteTable(
  "asset_transfers",
  {
    owner_id: integer("owner_id")
      .notNull()
      .references(() => owners.id, { onDelete: "cascade" }),
    operation_id: text("operation_id").notNull(),
    expected: text("expected", { mode: "json" }).$type<AssetReference>().notNull(),
    cancelled_at: isoTimestamp("cancelled_at"),
    created_at: isoTimestamp("created_at").notNull(),
  },
  (table) => [primaryKey({ columns: [table.owner_id, table.operation_id] })],
);
