import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import { extensionLoadStatusEnum, extensionSourceKindEnum } from "./enums";
import { projects } from "./projects";
import type { JsonObject } from "./types";
import { isoTimestamp } from "./types";

export const installed_extension_sources = sqliteTable(
  "extensions",
  {
    id: text("id").primaryKey(),
    install_name: text("install_name").notNull(),
    extension_id: text("extension_id").notNull(),
    display_name: text("display_name").notNull(),
    version: text("version"),
    source_kind: text("source_kind", { enum: extensionSourceKindEnum }).notNull(),
    source_path: text("source_path").notNull(),
    source_ref: text("source_ref"),
    manifest_json: text("manifest_json", { mode: "json" }).$type<JsonObject>().notNull().default({}),
    source_hash: text("source_hash"),
    loaded_revision: text("loaded_revision"),
    status: text("status", { enum: extensionLoadStatusEnum }).notNull().default("pending"),
    last_loaded_at: isoTimestamp("last_loaded_at"),
    last_error_json: text("last_error_json", { mode: "json" }).$type<JsonObject>(),
    created_at: isoTimestamp("created_at").notNull(),
    updated_at: isoTimestamp("updated_at").notNull(),
  },
  (table) => [uniqueIndex("installed_ext_source_path_uq").on(table.source_path)],
);

export const project_extensions = sqliteTable(
  "project_extensions",
  {
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    extension_ref: text("extension_ref")
      .notNull()
      .references(() => installed_extension_sources.id, { onDelete: "restrict" }),
    display_name: text("display_name"),
    enabled: integer("enabled", { mode: "boolean" }).notNull().default(true),
    config_json: text("config_json", { mode: "json" }).$type<JsonObject>().notNull().default({}),
    diagnostics_json: text("diagnostics_json", { mode: "json" }).$type<JsonObject>(),
    created_at: isoTimestamp("created_at").notNull(),
    updated_at: isoTimestamp("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.project_id, table.extension_ref] }),
    index("project_extensions_ref_idx").on(table.extension_ref),
  ],
);
