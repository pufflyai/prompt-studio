import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import type { SessionMessageSender } from "pst-api-contracts";
import { sessions } from "./sessions";
import { isoTimestamp } from "./types";

type HarnessParamsJson = Record<string, string | boolean>;

export const session_queue_entries = sqliteTable(
  "session_queue_entries",
  {
    queue_position: integer("queue_position").primaryKey({ autoIncrement: true }),
    session_id: text("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    model: text("model"),
    // requestPosition: the request a live-delivered submission joined; it owns the message's replies.
    steering_delivery_json: text("steering_delivery_json", { mode: "json" }).$type<{
      id: string;
      runStartedAt: string;
      requestPosition?: number;
    }>(),
    revision: text("revision").notNull(),
    prompt: text("prompt").notNull(),
    sender_json: text("sender_json", { mode: "json" }).$type<
      SessionMessageSender & { afterTurn?: number; runStartedAt?: string }
    >(),
    request_kind: text("request_kind").notNull().default("start"),
    question_response_json: text("question_response_json", { mode: "json" }),
    attachments_json: text("attachments_json", { mode: "json" }).$type<Array<{ file_id: string }>>(),
    params_json: text("params_json", { mode: "json" }).$type<HarnessParamsJson>(),
    dispatch_started_at: isoTimestamp("dispatch_started_at"),
    created_at: isoTimestamp("created_at").notNull(),
    updated_at: isoTimestamp("updated_at").notNull(),
  },
  (table) => [index("session_queue_entries_session_id_idx").on(table.session_id)],
);
