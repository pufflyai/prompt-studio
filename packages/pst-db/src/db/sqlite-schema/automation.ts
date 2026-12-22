import { index, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { projects } from "./projects";
import { jsonText } from "./types";

export const automation_tokens = sqliteTable(
  "automation_tokens",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    created_by: text("created_by").notNull(),
    token_prefix: text("token_prefix").notNull(),
    token_digest: text("token_digest").notNull(),
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    command_scopes_json: jsonText("command_scopes_json").$type<string[]>().notNull(),
    expires_at: text("expires_at").notNull(),
    last_used_at: text("last_used_at"),
    revoked_at: text("revoked_at"),
    created_at: text("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("automation_tokens_prefix_idx").on(table.token_prefix),
    index("automation_tokens_project_idx").on(table.project_id),
  ],
);
