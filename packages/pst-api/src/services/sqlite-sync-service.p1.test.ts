import { expect, test } from "bun:test";
import { DEFAULT_DATA_TABLE_SETTINGS, savedViewsKind, views } from "@pstdio/sdk/extensions";
import { EMPTY_VIEW_FILTER } from "pstdio-api-contracts";
import { EventBus } from "../features/sync/event-bus";
import { SYNCED_TABLES } from "../features/sync/synced-tables";
import { createRecordsBoardSync } from "../features/views/records-board-sync";
import { createSqliteAppLocalServices } from "../sqlite-app-local-services";
import { createSqliteRecordsFixture } from "../test-utils/sqlite-records.fixture";
import { createSqliteSyncService } from "./sqlite-sync-service";

const syncFor = (state: ReturnType<typeof createSqliteRecordsFixture>) => {
  const dbs = createSqliteAppLocalServices({
    db: state.connection.db,
    history: state.local.history,
    core: state.core,
    cleanup: {
      onCleanupError: (error) => {
        throw error;
      },
      onRepaired: () => {},
    },
  });
  const local = dbs.syncState;
  const boards = createRecordsBoardSync({
    records: state.records,
    eventBus: new EventBus(),
    projectIds: local.projectIds,
  });
  return { dbs, local, boards, service: createSqliteSyncService({ local, boards }) };
};

test("SQLite full state includes real Records views, local memberships, canonical source rows and anchors", async () => {
  const state = createSqliteRecordsFixture();
  const sync = syncFor(state);
  try {
    expect(await sync.local.projectIds()).toEqual(["p"]);
    const source = await sync.dbs.installedExtensionSourcesDBService.register({
      install_name: "boards",
      extension_id: "test.boards",
      display_name: "Boards",
      source_kind: "local_path",
      source_path: "/sync-boards",
    });
    const instance = await sync.dbs.extensionInstancesDBService.create({
      installed_extension_id: source.id,
      scope_type: "project",
      scope_id: "p",
    });
    const owner = { projectId: "p", ownerId: "test.boards" };
    await state.records.registerKinds({ ...owner, kinds: { "saved-view": savedViewsKind, note: { refs: "links" } } });
    const records = state.records.forOwner(owner);
    const viewApi = views(records, {
      kind: "saved-view",
      resolve: () => ({
        id: "test.boards.view.tasks",
        initialViews: [
          {
            id: "all",
            title: "All tasks",
            settings: DEFAULT_DATA_TABLE_SETTINGS,
            filter: EMPTY_VIEW_FILTER,
            sorts: [],
          },
        ],
      }),
    });
    await viewApi.list({ kind: "view", id: "tasks" });
    await records.commit({
      operationId: "sync-note",
      edits: [{ id: "note", kind: "note", replace: { title: "Ticket" } }],
    });
    const session = await sync.dbs.sessionsDBService.create({
      project_id: "p",
      title: "Local source",
      agent: "test",
      status: "completed",
    });
    const workspace = await sync.dbs.workspacesDBService.createStandalone({
      project_id: "p",
      name: "Current workspace",
    });
    const link = await sync.dbs.workspaceSessionsDBService.link(workspace.id, session.id);
    await state.core.links.add({ type: "session", id: session.id, projectId: "p", extensionId: "pstdio" }, [
      { type: "note", id: "note", extensionId: owner.ownerId, projectId: "p", role: "context" },
    ]);
    await sync.dbs.settingsDBService.update({ notifications_enabled: true });
    const snapshot = await sync.service.getFullState();
    expect(Object.keys(snapshot).sort()).toEqual([...SYNCED_TABLES].sort());
    expect(snapshot.installed_extension_sources).toContainEqual(expect.objectContaining(source));
    expect(snapshot.extension_instances).toContainEqual(instance);
    expect(snapshot.workspace_sessions).toEqual([link]);
    expect(snapshot.sessions).toContainEqual(
      expect.objectContaining({
        id: session.id,
        anchors_json: [expect.objectContaining({ id: "note", extensionId: "test.boards" })],
      }),
    );
    expect(snapshot.settings).toEqual([expect.objectContaining({ notifications_enabled: true })]);
    expect(snapshot.board_views).toEqual([
      expect.objectContaining({ title: "All tasks", project_id: "p", storage_kind: "saved-view" }),
    ]);
    expect(snapshot.board_default_views).toHaveLength(1);
    expect(snapshot.files).toEqual([]);
    const deletes = await sync.service.cascadeDeletes("projects", "p");
    expect(deletes).toContainEqual({ table: "workspace_sessions", id: session.id });
    expect(deletes).toContainEqual({ table: "sessions", id: session.id });
    expect(deletes).toContainEqual({ table: "workspaces", id: workspace.id });
    expect(deletes).toContainEqual({ table: "board_views", id: (snapshot.board_views[0] as { id: string }).id });
    expect(deletes).toContainEqual({
      table: "board_default_views",
      id: (snapshot.board_default_views[0] as { id: string }).id,
    });
    expect(deletes.at(-1)).toEqual({ table: "projects", id: "p" });
    const workspaceDeletes = await sync.service.cascadeDeletes("workspaces", workspace.id);
    expect(workspaceDeletes).toEqual([
      { table: "workspace_sessions", id: session.id },
      { table: "workspaces", id: workspace.id },
    ]);
    expect(await sync.service.cascadeDeletes("projects", "missing")).toEqual([]);
  } finally {
    await sync.boards.close();
    await sync.dbs.close();
    await state.close();
  }
});

test("SQLite sync does not create stored settings and excludes deleted metadata and private saved views", async () => {
  const state = createSqliteRecordsFixture();
  const sync = syncFor(state);
  try {
    const workspace = await sync.dbs.workspacesDBService.createStandalone({ project_id: "p", name: "Deleted" });
    await sync.dbs.workspacesDBService.softDelete(workspace.id);
    const privateOwner = {
      projectId: "p",
      ownerId: "test.boards",
      space: { type: "private" as const, userId: JSON.stringify(["https://manager.example", "alice"]) },
    };
    await state.records.registerKinds({ ...privateOwner, kinds: { "saved-view": savedViewsKind } });
    const privateViews = views(state.records.forOwner(privateOwner), {
      kind: "saved-view",
      resolve: () => ({
        id: "test.boards.view.tasks",
        initialViews: [
          {
            id: "secret",
            title: "PRIVATE",
            settings: DEFAULT_DATA_TABLE_SETTINGS,
            filter: EMPTY_VIEW_FILTER,
            sorts: [],
          },
        ],
      }),
    });
    await privateViews.list({ kind: "view", id: "tasks" });
    const snapshot = await sync.service.getFullState();
    expect(snapshot.settings).toEqual([]);
    expect(snapshot.workspaces).toEqual([]);
    expect(snapshot.board_views).toEqual([]);
    expect(snapshot.board_default_views).toEqual([]);
    expect(await sync.dbs.settingsDBService.getStored()).toBeNull();
    state.local.projects.remove("p");
    expect(await sync.local.projectIds()).toEqual([]);
  } finally {
    await sync.boards.close();
    await sync.dbs.close();
    await state.close();
  }
});
