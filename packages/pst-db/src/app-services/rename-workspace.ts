import { and, eq, isNull, ne } from "drizzle-orm";
import {
  WorkspaceNameConflictError,
  WorkspaceNameValidationError,
  WorkspaceNotRenameableError,
  workspaceNameMaxLength,
} from "pstdio-api-contracts";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { workspaces } from "../db/schemas.sqlite";
import { workspaceColumns } from "./local-columns";

const normalizedName = (name: string) => {
  const value = name.trim();
  if (!value) throw new WorkspaceNameValidationError("Workspace name is required");
  if (value.length > workspaceNameMaxLength)
    throw new WorkspaceNameValidationError(`Workspace name must be ${workspaceNameMaxLength} characters or less`);
  return value;
};
export const renameWorkspace = (db: SqliteDbClient, id: string, name: string) => {
  const value = normalizedName(name);
  return db.transaction(
    (tx) => {
      const current = tx
        .select(workspaceColumns)
        .from(workspaces)
        .where(and(eq(workspaces.id, id), eq(workspaces.archived, false), isNull(workspaces.deleted_at)))
        .get();
      if (!current) return null;
      if (current.is_default) throw new WorkspaceNotRenameableError("Default workspace cannot be renamed");
      const duplicate = tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(
          and(
            eq(workspaces.project_id, current.project_id),
            eq(workspaces.name, value),
            ne(workspaces.id, id),
            eq(workspaces.archived, false),
            isNull(workspaces.deleted_at),
          ),
        )
        .get();
      if (duplicate) throw new WorkspaceNameConflictError("Workspace name already exists");
      try {
        return (
          tx
            .update(workspaces)
            .set({ name: value, updated_at: new Date().toISOString() })
            .where(eq(workspaces.id, id))
            .returning(workspaceColumns)
            .get() ?? null
        );
      } catch (error) {
        const message = error instanceof Error ? `${error.message}\n${String(error.cause)}` : String(error);
        if (
          message.includes("workspaces_project_active_name_idx") ||
          message.includes("workspaces.project_id, workspaces.name")
        )
          throw new WorkspaceNameConflictError("Workspace name already exists");
        throw error;
      }
    },
    { behavior: "immediate" },
  );
};
