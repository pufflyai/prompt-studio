import { expect, test } from "bun:test";
import { join } from "node:path";
import { setImmediate as nextTurn } from "node:timers/promises";
import {
  closeSqliteAppOperations,
  createSqliteFilesAppService,
  createSqliteSessionsAppService,
} from "pstdio-db/sqlite";
import { createFilesStorageService } from "pstdio-storage";
import { EventBus } from "../features/sync/event-bus";
import { createSqliteRecordsFixture } from "../test-utils/sqlite-records.fixture";
import { createFileService } from "./file-service";
import { createSessionService } from "./session-service";

test("app close retains session and checkpoint ownership until the API finishes physical cleanup", async () => {
  const state = createSqliteRecordsFixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const owned: Promise<unknown>[] = [];
  try {
    const eventBus = new EventBus();
    const sessions = createSessionService({
      sessionsDb: createSqliteSessionsAppService(state.connection.db, state.core.links, {
        onCleanupError: (error) => {
          throw error;
        },
        onRepaired: () => {},
      }),
      eventBus,
    });
    const files = createFileService({
      filesDBService: createSqliteFilesAppService(state.connection.db, state.core.links),
      filesStorageService: createFilesStorageService(join(state.home, "storage")),
      eventBus,
    });
    const session = await sessions.create({ project_id: "p", title: "Saved", agent: "test", status: "completed" });
    const file = await files.upload({
      project_id: "p",
      file_name: "transcript.json",
      file_kind: "session_messages",
      data: Buffer.from("saved transcript"),
    });
    await sessions.update(session.id, { session_file_id: file.id });
    const removing = sessions.remove(session.id, {
      recoverRemovals: files.recoverRemovals,
      async prepareRemoval(...args) {
        const prepared = await files.prepareRemoval(...args);
        return {
          ...prepared,
          async commit() {
            entered.resolve();
            await release.promise;
            await prepared.commit();
          },
        };
      },
    });
    owned.push(removing);
    void removing.catch(entered.reject);
    await entered.promise;
    expect(await sessions.get(session.id)).toBeNull();
    expect(await files.get(file.id)).toBeNull();
    expect(await Bun.file(file.storage_path).text()).toBe("saved transcript");
    let closed = false;
    const closing = closeSqliteAppOperations(state.connection.db).then(() => {
      closed = true;
    });
    owned.push(closing);
    await nextTurn();
    expect(closed).toBe(false);
    release.resolve();
    expect((await removing).status).toBe("removed");
    await closing;
    expect(await Bun.file(file.storage_path).exists()).toBe(false);
  } finally {
    release.resolve();
    await Promise.allSettled(owned);
    await state.close();
  }
});

test("app close retains a file deletion through its API byte commit", async () => {
  const state = createSqliteRecordsFixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const owned: Promise<unknown>[] = [];
  try {
    const database = createSqliteFilesAppService(state.connection.db, state.core.links);
    const storage = createFilesStorageService(join(state.home, "storage"));
    const removals = storage.fileRemovals(database.authority);
    const files = createFileService({
      filesDBService: database,
      filesStorageService: {
        ...storage,
        fileRemovals: () => ({
          ...removals,
          async prepare(...args) {
            const prepared = await removals.prepare(...args);
            return {
              ...prepared,
              async commit() {
                entered.resolve();
                await release.promise;
                await prepared.commit();
              },
            };
          },
        }),
      },
      eventBus: new EventBus(),
    });
    const file = await files.upload({
      project_id: "p",
      file_name: "saved.txt",
      file_kind: "session_messages",
      data: Buffer.from("saved file"),
    });
    const removing = files.remove(file.id);
    owned.push(removing);
    void removing.catch(entered.reject);
    await entered.promise;
    expect(await files.get(file.id)).toBeNull();
    expect(await Bun.file(file.storage_path).text()).toBe("saved file");
    let closed = false;
    const closing = closeSqliteAppOperations(state.connection.db).then(() => {
      closed = true;
    });
    owned.push(closing);
    await nextTurn();
    expect(closed).toBe(false);
    release.resolve();
    expect(await removing).toBe(true);
    await closing;
    expect(await Bun.file(file.storage_path).exists()).toBe(false);
  } finally {
    release.resolve();
    await Promise.allSettled(owned);
    await state.close();
  }
});
