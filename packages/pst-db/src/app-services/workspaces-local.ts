import { and, eq, sql } from "drizzle-orm";
import type { SqliteDbClient as DbClient } from "../db/connection.sqlite";
import { workspaces } from "../db/schemas.sqlite";
import { withHistoryJournal } from "../sqlite-services/history-journal";
import { asyncService } from "./async-service";
import { softDeleteWorkspace } from "./delete-workspace";
import { workspaceColumns } from "./local-columns";
import {
  beginProviderOperation,
  updateProviderOperationProjection,
  updateProviderProjection,
} from "./provider-operations";
import { renameWorkspace } from "./rename-workspace";
import { attachInitialProvider, findByPath, listLocalRoots } from "./workspace-location";
import {
  buildWorkspaceRecord,
  type CreateInput,
  type DefaultWorkspaceInput,
  insertDefaultWorkspace,
  nextStandaloneWorkspaceShorthand,
  nextWorkspaceShorthand,
  nowTimestamp,
  selectDefaultWorkspace,
  standalonePrefix,
} from "./workspace-record";
export const createLocalWorkspaceOperations = (db: DbClient) => {
  const create = (input: CreateInput) => {
    const shorthandBase = input.shorthand_base;
    if (!shorthandBase) throw new Error("Workspace creation requires shorthand_base");
    const existingWorkspaces = db
      .select({ workspace_shorthand: workspaces.workspace_shorthand })
      .from(workspaces)
      .where(
        and(
          eq(workspaces.project_id, input.project_id),
          sql`${workspaces.workspace_shorthand} like ${`${shorthandBase}_A%`}`,
        ),
      )
      .all();
    const shorthand = nextWorkspaceShorthand(
      shorthandBase,
      existingWorkspaces.map((workspace) => workspace.workspace_shorthand),
    );
    const record = buildWorkspaceRecord({
      id: input.id,
      project_id: input.project_id,
      shorthand,
      name: input.name,
      branch: input.branch,
      root_path: input.root_path,
      anchors: input.anchors,
      provider_id: input.provider_id,
      provider_params_json: input.provider_params_json,
      provider_state: input.provider_state,
      provider_operation_id: input.provider_operation_id,
      provider_operation_kind: input.provider_operation_kind,
    });
    const created = db.transaction((tx) => {
      tx.insert(workspaces).values(record).run();
      const [row] = tx.select(workspaceColumns).from(workspaces).where(eq(workspaces.id, record.id)).all();
      return row!;
    });
    return created;
  };
  // Standalone workspaces use project-scoped `WS-<n>` shorthands.
  const createStandalone = (input: Omit<CreateInput, "shorthand_base">) => {
    const existingWorkspaces = db
      .select({ workspace_shorthand: workspaces.workspace_shorthand })
      .from(workspaces)
      .where(
        and(
          eq(workspaces.project_id, input.project_id),
          sql`${workspaces.workspace_shorthand} like ${`${standalonePrefix}%`}`,
        ),
      )
      .all();
    const shorthand = nextStandaloneWorkspaceShorthand(
      existingWorkspaces.map((workspace) => workspace.workspace_shorthand),
    );
    const record = buildWorkspaceRecord({
      id: input.id,
      project_id: input.project_id,
      shorthand,
      anchors: input.anchors,
      name: input.name,
      branch: input.branch,
      root_path: input.root_path,
      provider_id: input.provider_id,
      provider_params_json: input.provider_params_json,
      provider_state: input.provider_state,
      provider_operation_id: input.provider_operation_id,
      provider_operation_kind: input.provider_operation_kind,
    });
    return db.transaction((tx) => {
      tx.insert(workspaces).values(record).run();
      const [row] = tx.select(workspaceColumns).from(workspaces).where(eq(workspaces.id, record.id)).all();
      return row!;
    });
  };
  const list = (projectId: string) => {
    const rows = db
      .select(workspaceColumns)
      .from(workspaces)
      .where(
        and(
          eq(workspaces.project_id, projectId),
          eq(workspaces.archived, false),
          sql`${workspaces.deleted_at} is null`,
        ),
      )
      .orderBy(workspaces.created_at)
      .all();
    return rows;
  };
  const listForProviderReconciliation = (projectId: string) =>
    db
      .select({
        ...workspaceColumns,
      })
      .from(workspaces)
      .where(and(eq(workspaces.project_id, projectId), sql`${workspaces.deleted_at} is null`))
      .orderBy(workspaces.created_at)
      .all();
  const get = (id: string) => {
    const [row] = db.select(workspaceColumns).from(workspaces).where(eq(workspaces.id, id)).all();
    return row ?? null;
  };
  const getByShorthand = (projectId: string, shorthand: string) => {
    const [row] = db
      .select(workspaceColumns)
      .from(workspaces)
      .where(
        and(
          eq(workspaces.project_id, projectId),
          eq(workspaces.workspace_shorthand, shorthand),
          sql`${workspaces.deleted_at} is null`,
        ),
      )
      .all();
    return row ?? null;
  };
  const softDelete = (id: string, options?: Parameters<typeof softDeleteWorkspace>[2]) =>
    softDeleteWorkspace(db, id, options);
  const archive = (id: string) => {
    const timestamp = nowTimestamp();
    const [updated] = db
      .update(workspaces)
      .set({ archived: true, updated_at: timestamp })
      .where(eq(workspaces.id, id))
      .returning(workspaceColumns)
      .all();
    return updated ?? null;
  };
  const setStartupLogFileId = (id: string, fileId: string) => {
    const [updated] = db
      .update(workspaces)
      .set({ startup_log_file_id: fileId, updated_at: nowTimestamp() })
      .where(eq(workspaces.id, id))
      .returning(workspaceColumns)
      .all();
    return updated ?? null;
  };
  const setInitializing = (id: string, initializing: boolean) => {
    const [updated] = db
      .update(workspaces)
      .set({ initializing, updated_at: nowTimestamp() })
      .where(eq(workspaces.id, id))
      .returning(workspaceColumns)
      .all();
    return updated ?? null;
  };
  const setSetupError = (id: string, error: string | null) => {
    const [updated] = db
      .update(workspaces)
      .set({ setup_error: error, initializing: false, updated_at: nowTimestamp() })
      .where(eq(workspaces.id, id))
      .returning(workspaceColumns)
      .all();
    return updated ?? null;
  };
  const clearWorktree = (id: string) => {
    const [updated] = db
      .update(workspaces)
      .set({ branch: null, display_path: null, root_path: null, updated_at: nowTimestamp() })
      .where(eq(workspaces.id, id))
      .returning(workspaceColumns)
      .all();
    return updated ?? null;
  };
  const rename = (id: string, name: string) => renameWorkspace(db, id, name);
  return withHistoryJournal(db, "workspace", {
    create,
    createStandalone,
    createDefault: (input: DefaultWorkspaceInput) => insertDefaultWorkspace(db, input),
    attachInitialProvider: (id: string, input: Parameters<typeof attachInitialProvider>[2]) =>
      attachInitialProvider(db, id, input),
    getDefault: (projectId: string) => selectDefaultWorkspace(db, projectId),
    findByPath: (rootPath: string) => findByPath(db, rootPath),
    get,
    list,
    listForProviderReconciliation,
    listLocalRoots: () => listLocalRoots(db),
    getByShorthand,
    softDelete,
    archive,
    clearWorktree,
    setInitializing,
    setSetupError,
    setStartupLogFileId,
    updateProviderProjection: (id: string, input: Parameters<typeof updateProviderProjection>[2]) =>
      updateProviderProjection(db, id, input),
    updateProviderOperationProjection: (id: string, input: Parameters<typeof updateProviderOperationProjection>[2]) =>
      updateProviderOperationProjection(db, id, input),
    beginProviderOperation: (id: string, input: Parameters<typeof beginProviderOperation>[2]) =>
      beginProviderOperation(db, id, input),
    rename,
  });
};
export const createSqliteWorkspaceLocalService = (db: DbClient) => asyncService(createLocalWorkspaceOperations(db));
