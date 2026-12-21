import { test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inArray } from "drizzle-orm";
import {
  createActivityEventsDBService,
  createAutomationDBService,
  createDb,
  createExtensionFilesDBService,
  createExtensionInstancesDBService,
  createExtensionStorageDBService,
  createExtensionUserDataDBService,
  createFilesDBService,
  createInstalledExtensionSourcesDBService,
  createNotificationsDBService,
  createProjectsDBService,
  createSessionQueueEntriesDBService,
  createSessionsDBService,
  createWorkspaceSessionsDBService,
  createWorkspacesDBService,
  files,
} from "pst-db";
import { openSqliteDatabase, files as sqliteFiles } from "pst-db/sqlite";
import { EventBus } from "../features/sync/event-bus";
import { createSqliteAppRecordsState } from "../sqlite-app-records-state";

const openLegacy = async () => {
  const store = await createDb({ path: ":memory:" });
  const { db } = store;
  return {
    db,
    pglite: store.pglite,
    extensionFiles: createExtensionFilesDBService(db),
    automation: createAutomationDBService(db),
    activity: createActivityEventsDBService(db),
    queue: createSessionQueueEntriesDBService(db),
    projects: createProjectsDBService(db),
    files: createFilesDBService(db),
    sessions: createSessionsDBService(db),
    workspaces: createWorkspacesDBService(db),
    notifications: createNotificationsDBService(db),
    workspaceSessions: createWorkspaceSessionsDBService(db),
    sources: createInstalledExtensionSourcesDBService(db),
    instances: createExtensionInstancesDBService(db),
    extensionUserDataService: createExtensionUserDataDBService(db),
    recovery: createExtensionStorageDBService(db).recovery,
    setOwner: async (owner: string, ids: string[]) => {
      await db.update(files).set({ owner }).where(inArray(files.id, ids));
    },
    close: store.close,
  };
};

const openSqlite = async (home: string, storageRoot: string) => {
  const connection = openSqliteDatabase({ home, experimental: true });
  try {
    const state = createSqliteAppRecordsState({
      db: connection.db,
      home,
      storageRoot,
      deviceId: "local-test",
      eventBus: new EventBus(),
      identity: () => undefined,
      cleanup: {
        onCleanupError: (err) => {
          throw err;
        },
        onRepaired: () => {},
      },
    });
    return {
      sqlite: connection.sqlite,
      extensionFiles: state.app.extensionFilesDBService,
      state,
      automation: state.app.automationDBService,
      activity: state.sessionEvents,
      queue: state.app.sessionQueueEntriesDBService,
      projects: state.app.projectsDBService,
      files: state.app.filesDBService,
      sessions: state.app.sessionsDBService,
      workspaces: state.app.workspacesDBService,
      notifications: state.app.notificationsDBService,
      workspaceSessions: state.app.workspaceSessionsDBService,
      sqliteDb: connection.db,
      sources: state.app.installedExtensionSourcesDBService,
      instances: state.app.extensionInstancesDBService,
      extensionUserDataService: state.extensionBindings.extensionUserDataService,
      recovery: state.manager.recovery,
      setOwner: async (owner: string, ids: string[]) => {
        connection.db.update(sqliteFiles).set({ owner }).where(inArray(sqliteFiles.id, ids)).run();
      },
      async close() {
        try {
          await state.close();
        } finally {
          connection.close();
        }
      },
    };
  } catch (error) {
    connection.close();
    throw error;
  }
};

export type LocalServices = Awaited<ReturnType<typeof openLegacy | typeof openSqlite>>;
export const testLocalServices = (name: string, run: (store: LocalServices, storageRoot: string) => Promise<void>) => {
  for (const open of [openLegacy, openSqlite]) {
    test(open === openLegacy ? name : `SQLite – ${name}`, async () => {
      const home = await mkdtemp(join(tmpdir(), "local-services-"));
      const root = join(home, "storage");
      try {
        const store = await open(home, root);
        try {
          await run(store, root);
        } finally {
          await store.close();
        }
      } finally {
        await rm(home, { force: true, recursive: true });
      }
    });
  }
};

export const pauseFirstSessionRead = <T extends LocalServices["sessions"]>(raw: T) => {
  const read = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let first = true;
  const sessionsDb = {
    ...raw,
    get: async (id: string) => {
      const snapshot = await raw.get(id);
      if (first) {
        first = false;
        read.resolve();
        await release.promise;
      }
      return snapshot;
    },
  };
  return { sessionsDb, read: read.promise, release: release.resolve };
};
