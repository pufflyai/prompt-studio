import { sql } from "drizzle-orm";
import { check, index, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { extensionLoadStatusEnum, extensionSourceKindEnum } from "./enums";
import { isoTimestamp } from "./iso-timestamp";
import { projects } from "./projects";
import type { JsonObject } from "./types";
import { boolean, jsonText } from "./types";

export const installed_extension_sources = sqliteTable(
  "extensions",
  {
    id: text("id").primaryKey(),
    install_name: text("install_name").notNull(),
    extension_id: text("extension_id").notNull(),
    display_name: text("display_name").notNull(),
    version: text("version"),
    source_kind: extensionSourceKindEnum("source_kind").notNull(),
    source_path: text("source_path").notNull(),
    source_ref: text("source_ref"),
    manifest_json: jsonText("manifest_json").$type<JsonObject>().notNull().default({}),
    source_hash: text("source_hash"),
    loaded_revision: text("loaded_revision"),
    status: extensionLoadStatusEnum("status").notNull().default("pending"),
    last_loaded_at: isoTimestamp("last_loaded_at"),
    last_error_json: jsonText("last_error_json").$type<JsonObject>(),
    created_at: isoTimestamp("created_at").notNull(),
    updated_at: isoTimestamp("updated_at").notNull(),
  },
  (table) => [
    check("extensions_source_kind_check", sql`${table.source_kind} IN ('local_path', 'git', 'registry')`),
    check("extensions_status_check", sql`${table.status} IN ('pending', 'loaded', 'error', 'missing', 'disabled')`),
    uniqueIndex("installed_ext_source_path_uq").on(table.source_path),
    index("installed_ext_identity_idx").on(table.extension_id, table.id),
  ],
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
    enabled: boolean("enabled").notNull().default(true),
    config_json: jsonText("config_json").$type<JsonObject>().notNull().default({}),
    diagnostics_json: jsonText("diagnostics_json").$type<JsonObject>(),
    created_at: isoTimestamp("created_at").notNull(),
    updated_at: isoTimestamp("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.project_id, table.extension_ref] }),
    index("project_extensions_ref_idx").on(table.extension_ref),
  ],
);
