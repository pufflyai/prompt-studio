import { index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { isoTimestamp } from "./iso-timestamp";
import { projects } from "./projects";
import { jsonText } from "./types";

// Admission metadata only. Prompt, attachments and transcript retain their existing owners.
export const session_submissions = sqliteTable(
  "session_submissions",
  {
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    owner_id: text("owner_id").notNull(),
    extension_id: text("extension_id").notNull(),
    key: text("key").notNull(),
    fingerprint: text("fingerprint").notNull(),
    device_id: text("device_id").notNull(),
    session_id: text("session_id").notNull(),
    queue_position: integer("queue_position").notNull(),
    status: text("status").notNull().default("queued"),
    assistant_message_ids: jsonText("assistant_message_ids").$type<string[]>().notNull().default([]),
    exit_cause: text("exit_cause"),
    created_at: isoTimestamp("created_at").notNull(),
    deleted_at: isoTimestamp("deleted_at"),
  },
  (table) => [
    primaryKey({ columns: [table.project_id, table.owner_id, table.extension_id, table.key] }),
    index("session_submissions_session_idx").on(table.session_id),
  ],
);
