import { boolean, index, jsonb, pgTable, text } from "drizzle-orm/pg-core";
import type { ExtensionSessionUsage } from "pst-api-contracts/extension-kernel";
import { sessionStatusEnum } from "./enums";
import { files } from "./files";
import { isoTimestamp } from "./iso-timestamp";
import { projects } from "./projects";
import { workspaces } from "./workspaces";

type HarnessParamsJson = Record<string, string | boolean>;

export const sessions = pgTable(
  "sessions",
  {
    started_by: text("started_by").$type<import("pst-api-contracts").SessionStarter>(),
    change_positions: jsonb("change_positions").$type<import("pst-api-contracts").SessionChangePositions>(),
    usage_json: jsonb("usage_json").$type<ExtensionSessionUsage>(),
    id: text("id").primaryKey(),
    workspace_id: text("workspace_id").references(() => workspaces.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    status: sessionStatusEnum("status").notNull().default("in_progress"),
    project_id: text("project_id").references(() => projects.id, { onDelete: "cascade" }),
    archived: boolean("archived").notNull().default(false),
    last_request_started: isoTimestamp("last_request_started"),
    last_request_ended: isoTimestamp("last_request_ended"),
    agent: text("agent"),
    last_selected_model: text("last_selected_model"),
    agent_session_id: text("agent_session_id"),
    session_file_id: text("session_file_id").references(() => files.id),
    original_session_id: text("original_session_id"),
    cwd: text("cwd"),
    params_json: jsonb("params_json").$type<HarnessParamsJson>(),
    created_at: isoTimestamp("created_at").notNull(),
    updated_at: isoTimestamp("updated_at").notNull(),
  },
  (table) => [
    index("sessions_project_created_id_idx").on(table.project_id, table.created_at, table.id),
    index("sessions_workspace_idx").on(table.workspace_id),
  ],
);
