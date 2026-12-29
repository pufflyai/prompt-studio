import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

import { projects } from "./projects";

/** Shown aliases and confirmed claims share one indexed allocation history.
 * Each projection replaces its own flags; tuples leave when neither projection references them.
 * Project deletion cascades through every retained claim and allocation floor. */
export const resource_numbers = sqliteTable(
  "resource_numbers",
  {
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    shorthand: text("shorthand").notNull().generatedAlwaysAs(sql`prefix || '-' || value`),
    resource_id: text("resource_id").notNull(),
    extension_id: text("extension_id").notNull(),
    kind: text("kind").notNull(),
    prefix: text("prefix").notNull(),
    value: integer("value").notNull(),
    current: integer("current", { mode: "boolean" }).notNull().default(false),
    alias: integer("alias", { mode: "boolean" }).notNull().default(false),
    canonical: integer("canonical", { mode: "boolean" }).notNull().default(false),
    canonical_current: integer("canonical_current", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [
    unique().on(table.project_id, table.shorthand, table.resource_id),
    index("resource_numbers_resource").on(table.project_id, table.resource_id),
    index("resource_numbers_floor").on(table.project_id, table.prefix, table.value),
    index("resource_numbers_canonical_claim")
      .on(table.project_id, table.extension_id, table.kind, table.prefix, table.value)
      .where(sql`${table.canonical_current}=true`),
  ],
);
