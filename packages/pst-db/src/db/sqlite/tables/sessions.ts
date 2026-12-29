import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import type { ExtensionSessionUsage } from "pst-api-contracts/extension-kernel";
import { sessionStatusEnum } from "./enums";
import { files } from "./files";
import { projects } from "./projects";
import { isoTimestamp } from "./types";
import { workspaces } from "./workspaces";

type HarnessParamsJson = Record<string, string | boolean>;

export const sessions = sqliteTable(
  "sessions",
  {
    change_positions: text("change_positions", { mode: "json" }).$type<
      import("pst-api-contracts").SessionChangePositions
    >(),
    usage_json: text("usage_json", { mode: "json" }).$type<ExtensionSessionUsage>(),
    id: text("id").primaryKey(),
    workspace_id: text("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    status: text("status", { enum: sessionStatusEnum }).notNull().default("in_progress"),
    project_id: text("project_id").references(() => projects.id, { onDelete: "cascade" }),
    archived: integer("archived", { mode: "boolean" }).notNull().default(false),
    last_request_started: isoTimestamp("last_request_started"),
    last_request_ended: isoTimestamp("last_request_ended"),
    agent: text("agent"),
    last_selected_model: text("last_selected_model"),
    agent_session_id: text("agent_session_id"),
    session_file_id: text("session_file_id").references(() => files.id),
    original_session_id: text("original_session_id"),
    cwd: text("cwd"),
    params_json: text("params_json", { mode: "json" }).$type<HarnessParamsJson>(),
    created_at: isoTimestamp("created_at").notNull(),
    updated_at: isoTimestamp("updated_at").notNull(),
  },
  (table) => [
    index("sessions_project_created_id_idx").on(table.project_id, table.created_at, table.id),
    index("sessions_workspace_idx").on(table.workspace_id),
  ],
);
