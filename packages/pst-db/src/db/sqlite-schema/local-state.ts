import { sql } from "drizzle-orm";
import { check, index, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { projects } from "./projects";
import { jsonText } from "./types";

// Only the latest projection hashes are retained. The item owns its file bytes.
export const projections = sqliteTable(
  "projections",
  {
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    item_id: text("item_id").notNull(),
    path: text("path").notNull(),
    root: text("root").notNull(),
    baseline_sha256: text("baseline_sha256"),
    pending_sha256: text("pending_sha256"),
  },
  (table) => [
    primaryKey({ columns: [table.project_id, table.item_id] }),
    index("projections_pending_page_idx")
      .on(table.project_id, table.item_id)
      .where(sql`${table.pending_sha256} IS NOT NULL`),
  ],
);

// Replaced by key and removed with its project, or explicitly reset for device/global values.
export const device_preferences = sqliteTable(
  "device_preferences",
  {
    scope: text("scope")
      .$type<"global" | "user" | "project" | "device" | "workspace" | "session" | "resource">()
      .notNull(),
    scope_id: text("scope_id").notNull(),
    extension_id: text("extension_id").notNull().default(""),
    key: text("key").notNull(),
    value: jsonText("value").$type<unknown>(),
    project_id: text("project_id").references(() => projects.id, { onDelete: "cascade" }),
    updated_at: text("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.scope, table.scope_id, table.extension_id, table.key] }),
    index("device_preferences_project_page_idx").on(
      table.project_id,
      table.scope,
      table.scope_id,
      table.extension_id,
      table.key,
    ),
    index("device_preferences_extension_idx").on(table.extension_id),
  ],
);

// One latest cursor per schedule on this executing device; no per-occurrence history.
export const schedule_cursors = sqliteTable(
  "schedule_cursors",
  {
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    schedule_id: text("schedule_id").notNull(),
    occurrence: text("occurrence").notNull(),
    status: text("status", { enum: ["started", "completed", "failed", "skipped"] }).notNull(),
    at: text("at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.project_id, table.schedule_id] }),
    check("schedule_cursors_status_check", sql`${table.status} IN ('started', 'completed', 'failed', 'skipped')`),
  ],
);

export const meta = sqliteTable("meta", {
  key: text("key").primaryKey(),
  value: jsonText("value").$type<unknown>().notNull(),
});
