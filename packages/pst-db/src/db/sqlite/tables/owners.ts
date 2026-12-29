import { integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

import type { StorageRecordIndex } from "pst-sync-contracts";
import { projects } from "./projects";
import { bytes } from "./types";

/** Stable local keys; project deletion owns the lifetime of every storage owner. */
export const owners = sqliteTable(
  "owners",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    extension_id: text("extension_id").notNull(),
    epoch: text("epoch"),
    joined: integer("joined", { mode: "boolean" }).notNull().default(false),
    after: integer("after").notNull().default(0),
    state_id: text("state_id"),
    through: integer("through").notNull().default(0),
    pending_bytes: integer("pending_bytes").notNull().default(0),
    state_bytes: integer("state_bytes").notNull().default(0),
    skipped: integer("skipped", { mode: "boolean" }).notNull().default(false),
    receipt_root: bytes("receipt_root"),
    revision: integer("revision").notNull().default(0),
    numbers_revision: integer("numbers_revision").notNull().default(0),
    live_count: integer("live_count").notNull().default(0),
    record_indexes: text("record_indexes", { mode: "json" })
      .$type<Record<string, StorageRecordIndex>>()
      .notNull()
      .default({}),
    history_cursor: text("history_cursor"),
    history_migrated: integer("history_migrated", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [unique("owners_project_extension_unique").on(table.project_id, table.extension_id)],
);
