import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { SqliteDbClient as DbClient } from "../db/connection.sqlite";
import { projects, workspaces } from "../db/schemas.sqlite";
import { workspaceColumns } from "./local-columns";
import { type JsonObject, nowTimestamp } from "./workspace-record";
export const attachInitialProvider = (
  db: DbClient,
  id: string,
  input: {
    provider_id: string;
    provider_params_json: JsonObject;
    root_path?: string;
    provider_operation_id: string;
  },
) => {
  const rows = db
    .update(workspaces)
    .set({
      ...input,
      provider_state: "provisioning",
      provider_operation_kind: "create",
      updated_at: nowTimestamp(),
    })
    .where(
      and(
        eq(workspaces.id, id),
        eq(workspaces.is_default, true),
        isNull(workspaces.root_path),
        isNull(workspaces.provider_ref_json),
        isNull(workspaces.provider_operation_id),
      ),
    )
    .returning(workspaceColumns)
    .all();
  return rows.at(0) ?? null;
};
// A folder belongs to at most one active workspace, so its path identifies the owning workspace.
export const findByPath = (db: DbClient, rootPath: string) => {
  const rows = db
    .select({ workspace: workspaces })
    .from(workspaces)
    .innerJoin(projects, eq(workspaces.project_id, projects.id))
    .where(and(eq(workspaces.root_path, rootPath), isNull(workspaces.deleted_at), isNull(projects.deleted_at)))
    .all();
  return rows.at(0)?.workspace ?? null;
};

export const listLocalRoots = (db: DbClient) =>
  db
    .selectDistinct({ root: workspaces.root_path })
    .from(workspaces)
    .where(and(eq(workspaces.execution_kind, "local"), isNotNull(workspaces.root_path), isNull(workspaces.deleted_at)))
    .all()
    .flatMap(({ root }) => (root ? [root] : []));
