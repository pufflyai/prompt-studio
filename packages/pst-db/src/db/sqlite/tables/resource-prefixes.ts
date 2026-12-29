import { integer, primaryKey, sqliteTable, text, unique } from "drizzle-orm/sqlite-core";

import { projects } from "./projects";

export const resource_prefixes = sqliteTable(
  "resource_prefixes",
  {
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    prefix: text("prefix").notNull(),
    extension_id: text("extension_id").notNull(),
    kind: text("kind").notNull(),
    next_value: integer("next_value").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.project_id, table.prefix] }),
    unique("resource_prefixes_project_extension_kind_unique").on(table.project_id, table.extension_id, table.kind),
  ],
);
