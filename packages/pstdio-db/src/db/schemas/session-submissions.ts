import { index, integer, jsonb, pgTable, primaryKey, text } from "drizzle-orm/pg-core";
import type { AssetReference } from "pstdio-api-contracts";
import { isoTimestamp } from "./iso-timestamp";
import { projects } from "./projects";
import { sessions } from "./sessions";

// Admission metadata only. Prompt, attachments and transcript retain their existing owners.
export const session_submissions = pgTable(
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
    assistant_message_ids: jsonb("assistant_message_ids").$type<string[]>().notNull().default([]),
    exit_cause: text("exit_cause"),
    created_at: isoTimestamp("created_at").notNull(),
    deleted_at: isoTimestamp("deleted_at"),
  },
  (table) => [
    primaryKey({ columns: [table.project_id, table.owner_id, table.extension_id, table.key] }),
    index("session_submissions_session_idx").on(table.session_id),
  ],
);

// The caller owns the frozen asset. A session binds it atomically at admission.
export const session_instruction_files = pgTable("session_instruction_files", {
  session_id: text("session_id")
    .primaryKey()
    .references(() => sessions.id, { onDelete: "cascade" }),
  extension_id: text("extension_id").notNull(),
  asset: jsonb("asset").$type<AssetReference>().notNull(),
});
