import { and, eq, isNull } from "drizzle-orm";
import type { SqliteDbClient as DbClient } from "../db/connection.sqlite";
import { workspaces } from "../db/schemas.sqlite";
import { createSqliteResourceRemovals } from "../sqlite-services/resource-removals";
import { workspaceColumns } from "./local-columns";
import { nowTimestamp } from "./workspace-record";
export const softDeleteWorkspace = (
  db: DbClient,
  id: string,
  options?: {
    forget?: boolean;
  },
) =>
  db.transaction((tx) => {
    const timestamp = nowTimestamp();
    const [row] = tx
      .update(workspaces)
      .set({ deleted_at: timestamp, archived: true, updated_at: timestamp })
      .where(
        and(
          eq(workspaces.id, id),
          isNull(workspaces.deleted_at),
          ...(options?.forget
            ? [
                eq(workspaces.is_default, false),
                eq(workspaces.provider_state, "provider_missing"),
                eq(workspaces.execution_kind, "remote"),
                isNull(workspaces.provider_ref_json),
                isNull(workspaces.root_path),
              ]
            : []),
        ),
      )
      .returning(workspaceColumns)
      .all();
    if (!row) return null;
    createSqliteResourceRemovals(tx).enqueue({ kind: "workspace", id: row.id, projectId: row.project_id });
    return { workspace: row, changes: [] };
  });
