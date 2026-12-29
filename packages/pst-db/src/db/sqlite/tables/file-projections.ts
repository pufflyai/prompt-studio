import { sql } from "drizzle-orm";
import { foreignKey, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";

import type { ArtifactFileProjection } from "pst-api-contracts";
import { documents } from "./documents";
import { owners } from "./owners";

export const file_projections = sqliteTable(
  "file_projections",
  {
    owner_id: integer("owner_id")
      .notNull()
      .references(() => owners.id, { onDelete: "cascade" }),
    root: text("root").notNull(),
    path: text("path").notNull(),
    document_id: integer("document_id"),
    state: text("state", { mode: "json" }).$type<ArtifactFileProjection[string]>(),
    baseline_sha256: text("baseline_sha256"),
    baseline_bytes: integer("baseline_bytes"),
    pending_sha256: text("pending_sha256"),
    pending_bytes: integer("pending_bytes"),
    completed_revision: integer("completed_revision").notNull().default(0),
  },
  (table) => [
    primaryKey({ columns: [table.owner_id, table.root, table.path] }),
    index("file_projections_document").on(table.owner_id, table.document_id),
    index("file_projections_native_pending")
      .on(table.owner_id, table.path)
      .where(sql`${table.root}='["native","handler"]'`),
    foreignKey({
      columns: [table.owner_id, table.document_id],
      foreignColumns: [documents.owner_id, documents.id],
    }).onDelete("cascade"),
  ],
);
