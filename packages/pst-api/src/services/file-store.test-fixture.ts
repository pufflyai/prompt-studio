import { test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inArray } from "drizzle-orm";
import {
  createDb,
  createExtensionInstancesDBService,
  createExtensionStorageDBService,
  createExtensionUserDataDBService,
  createFilesDBService,
  createInstalledExtensionSourcesDBService,
  createProjectsDBService,
  createSessionsDBService,
  files,
} from "pst-db";
import { openSqliteDatabase, files as sqliteFiles } from "pst-db/sqlite";
import { EventBus } from "../features/sync/event-bus";
import { createSqliteAppRecordsState } from "../sqlite-app-records-state";

const openLegacy = async () => {
  const store = await createDb({ path: ":memory:" });
  const { db } = store;
  return {
    projects: createProjectsDBService(db),
    files: createFilesDBService(db),
    sessions: createSessionsDBService(db),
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
      deviceId: "file-test",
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
      projects: state.app.projectsDBService,
      files: state.app.filesDBService,
      sessions: state.app.sessionsDBService,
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

type FileStore = Awaited<ReturnType<typeof openLegacy | typeof openSqlite>>;
export const testFileStore = (name: string, run: (store: FileStore, storageRoot: string) => Promise<void>) => {
  for (const open of [openLegacy, openSqlite]) {
    test(open === openLegacy ? name : `SQLite – ${name}`, async () => {
      const home = await mkdtemp(join(tmpdir(), "file-store-"));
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
