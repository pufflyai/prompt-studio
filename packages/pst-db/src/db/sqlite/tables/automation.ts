import { index, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { projects } from "./projects";
import type { JsonObject } from "./types";
import { isoTimestamp } from "./types";

export type AutomationRunStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled" | "rejected";
export type AutomationRunError = { code: string; message: string; retryable: boolean };

export const automation_runs = sqliteTable(
  "automation_runs",
  {
    id: text("id").primaryKey(),
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    principal: text("principal").notNull(),
    command_id: text("command_id").notNull(),
    idempotency_key: text("idempotency_key").notNull(),
    input_hash: text("input_hash").notNull(),
    input_json: text("input_json", { mode: "json" }).$type<JsonObject>().notNull(),
    status: text("status").$type<AutomationRunStatus>().notNull(),
    result_json: text("result_json", { mode: "json" }).$type<unknown>(),
    error_json: text("error_json", { mode: "json" }).$type<AutomationRunError>(),
    created_at: isoTimestamp("created_at").notNull(),
    started_at: isoTimestamp("started_at"),
    finished_at: isoTimestamp("finished_at"),
  },
  (table) => [
    index("automation_runs_project_status_idx").on(table.project_id, table.status),
    uniqueIndex("automation_runs_idempotency_idx").on(
      table.principal,
      table.project_id,
      table.command_id,
      table.idempotency_key,
    ),
  ],
);
