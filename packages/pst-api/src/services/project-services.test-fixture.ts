import { DEFAULT_DATA_TABLE_SETTINGS, savedViewsKind, views } from "@pstdio/sdk/extensions";
import { EMPTY_VIEW_FILTER, WORKSPACES_COLLECTION_ID } from "pst-api-contracts";
import { createBoardViewsDBService } from "pst-db";
import { EventBus } from "../features/sync/event-bus";
import { createLegacySyncState } from "../features/sync/legacy-sync-state";
import { recordViewAddress } from "../features/views/record-view-address";
import { createRecordsBoardSync } from "../features/views/records-board-sync";
import { type LocalServices, testLocalServices } from "./local-services.test-fixture";
import { createProjectService } from "./project-service";
import { createSqliteSyncService } from "./sqlite-sync-service";
import { createSyncService } from "./sync-service";

// Include the Records projection used by the SQLite host so deletion tests see
// the same saved views as connected clients.
const openServices = (store: LocalServices) => {
  const eventBus = new EventBus();
  const sync = () => {
    if ("db" in store)
      return { syncService: createSyncService({ state: createLegacySyncState(store.db) }), close: () => {} };
    const { app, manager, projectWork } = store.state;
    const boards = createRecordsBoardSync({
      records: manager.records,
      eventBus,
      projectWork,
      projectIds: app.syncState.projectIds,
    });
    return { syncService: createSqliteSyncService({ local: app.syncState, boards }), close: boards.close };
  };
  const { syncService, close } = sync();
  const projectService = createProjectService({
    projectsDBService: store.projects,
    syncService,
    eventBus,
    work: "state" in store ? store.state.projectWork : undefined,
  });
  return { store, eventBus, projectService, syncService, close };
};
type Services = ReturnType<typeof openServices>;
export const testProjectServices = (name: string, run: (services: Services, storageRoot: string) => Promise<void>) =>
  testLocalServices(name, async (store, storageRoot) => {
    const services = openServices(store);
    try {
      await run(services, storageRoot);
    } finally {
      await services.close();
    }
  });

// Return the public row identities produced by the two saved-view stores.
export const saveTestView = async (store: LocalServices, projectId: string, extensionId: string | null) => {
  const boardId = extensionId ? "tasks" : WORKSPACES_COLLECTION_ID;
  if ("db" in store) {
    const service = createBoardViewsDBService(store.db);
    const scope = { project_id: projectId, extension_id: extensionId, board_id: boardId };
    const id = extensionId
      ? (
          await service.create({
            ...scope,
            title: "Shared",
            settings: { viewMode: "board", columnGrouping: "none", rowGrouping: "none", displayProperties: [] },
            filter: EMPTY_VIEW_FILTER,
            sorts: [],
          })
        ).id
      : "builtin";
    await service.setDefault(scope, id);
    return { id, defaultId: JSON.stringify([projectId, extensionId, boardId]) };
  }
  const records = store.state.manager.records;
  const ownerId = extensionId ?? "core";
  const kind = extensionId ? "saved-view" : "view";
  const owner = { projectId, ownerId };
  if (extensionId) await records.registerKinds({ ...owner, kinds: { [kind]: savedViewsKind } });
  const api = views(records.forOwner(owner), {
    kind,
    resolve: () => ({
      id: extensionId ? `${extensionId}.view.${boardId}` : boardId,
      initialViews: [
        { id: "builtin", title: "All", settings: DEFAULT_DATA_TABLE_SETTINGS, filter: EMPTY_VIEW_FILTER, sorts: [] },
      ],
    }),
  });
  const board = { kind: "view" as const, id: boardId };
  const row = extensionId ? await api.create(board, { title: "Shared" }) : (await api.list(board)).views[0]!;
  await api.setDefault(board, row.id);
  return {
    id: recordViewAddress(projectId, { extensionId: ownerId, storageKind: kind }, row.id),
    defaultId: JSON.stringify([projectId, ownerId, kind, boardId]),
  };
};
