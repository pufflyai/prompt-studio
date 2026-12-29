import { sql } from "drizzle-orm";
import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import { files } from "./files";
import { projects } from "./projects";
import { isoTimestamp } from "./types";

type JsonObject = Record<string, unknown>;

export type WorkspaceProviderRef = {
  version: number;
  data: JsonObject;
};

export type WorkspaceProviderState =
  | "provisioning"
  | "ready"
  | "failed"
  | "cancelled"
  | "archiving"
  | "archived"
  | "deleting"
  | "provider_missing";

export type WorkspaceCapabilities = {
  files: "none" | "read" | "write";
  diff: boolean;
  merge: boolean;
  rebase: boolean;
  delete: boolean;
};

export const defaultLocalWorkspaceCapabilities: WorkspaceCapabilities = {
  files: "write",
  diff: true,
  merge: true,
  rebase: true,
  delete: true,
};

export const folderWorkspaceCapabilities: WorkspaceCapabilities = {
  files: "write",
  diff: false,
  merge: false,
  rebase: false,
  delete: false,
};

export type WorkspaceProviderError = {
  code: string;
  message: string;
  retryable: boolean;
  occurred_at: string;
};

export const workspaces = sqliteTable(
  "workspaces",
  {
    id: text("id").primaryKey(),
    project_id: text("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    branch: text("branch"),
    root_path: text("root_path"),
    // An unspecified workspace is a root checkout. Isolated worktrees are created only through
    // the provider flow, which always writes pstdio.worktree explicitly.
    provider_id: text("provider_id").notNull().default("pstdio.root"),
    provider_params_json: text("provider_params_json", { mode: "json" }).$type<JsonObject>().notNull().default({}),
    provider_ref_json: text("provider_ref_json", { mode: "json" }).$type<WorkspaceProviderRef>(),
    provider_state: text("provider_state").$type<WorkspaceProviderState>().notNull().default("ready"),
    execution_kind: text("execution_kind").$type<"local" | "remote">().notNull().default("local"),
    provider_operation_id: text("provider_operation_id"),
    provider_operation_kind: text("provider_operation_kind").$type<"create" | "cancel" | "archive" | "delete">(),
    provider_error_json: text("provider_error_json", { mode: "json" }).$type<WorkspaceProviderError>(),
    provider_capabilities_json: text("provider_capabilities_json", { mode: "json" })
      .$type<WorkspaceCapabilities>()
      .notNull()
      .default(defaultLocalWorkspaceCapabilities),
    display_path: text("display_path"),
    // Marks the auto-created workspace that targets the project's root repo on
    // its current branch (no isolated worktree). At most one per project.
    is_default: integer("is_default", { mode: "boolean" }).notNull().default(false),
    archived: integer("archived", { mode: "boolean" }).notNull().default(false),
    workspace_shorthand: text("workspace_shorthand").notNull(),
    initializing: integer("initializing", { mode: "boolean" }).notNull().default(false),
    setup_error: text("setup_error"),
    startup_log_file_id: text("startup_log_file_id").references(() => files.id, { onDelete: "set null" }),
    created_at: isoTimestamp("created_at").notNull(),
    updated_at: isoTimestamp("updated_at").notNull(),
    deleted_at: isoTimestamp("deleted_at"),
  },
  (table) => [
    uniqueIndex("workspaces_project_workspace_shorthand_idx").on(table.project_id, table.workspace_shorthand),
    uniqueIndex("workspaces_project_default_idx").on(table.project_id).where(sql`${table.is_default} = true`),
    uniqueIndex("workspaces_project_active_name_idx")
      .on(table.project_id, table.name)
      .where(sql`${table.deleted_at} is null`),
    // A folder holds one .pstdio/config.json, so it can belong to only one workspace.
    uniqueIndex("workspaces_active_root_path_idx").on(table.root_path).where(sql`${table.deleted_at} is null`),
  ],
);
