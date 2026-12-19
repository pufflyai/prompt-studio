import { createHash } from "node:crypto";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { createAppRecordsServices } from "../../records/service";
import { historyOwnerKey } from "./identity";
import { historyKinds } from "./kinds";
import { createHistoryPublisher } from "./publisher";
import { createHistoryQueries } from "./queries";

export const historyAccount = { managerOrigin: "https://manager.example", accountId: "user-a" };

export const historyFixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "core-history-"));
  const home = join(root, "home");
  const storageRoot = join(root, "storage");
  let connection = openSqliteDatabase({ home, experimental: true });
  let local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const create = async () => createAppRecordsServices({ home, storageRoot, deviceId: "device-a", local });
  let app = await create().catch(async (error) => {
    connection.close();
    await rm(root, { recursive: true, force: true });
    throw error;
  });
  let records = app.records;
  const owner = (projectId = "p", accountId = "user-a", managerOrigin = historyAccount.managerOrigin) => ({
    projectId,
    ownerId: "core",
    space: { type: "private" as const, userId: historyOwnerKey({ managerOrigin, accountId }) },
  });
  const register = async (projectId = "p", accountId = "user-a", managerOrigin = historyAccount.managerOrigin) => {
    await records.registerKinds({
      ...owner(projectId, accountId, managerOrigin),
      kinds: historyKinds,
    });
  };
  await register().catch(async (error) => {
    await records.close();
    connection.close();
    await rm(root, { recursive: true, force: true });
    throw error;
  });
  const publishers: ReturnType<typeof createHistoryPublisher>[] = [];
  const queries: ReturnType<typeof createHistoryQueries>[] = [];
  const publisher = (options: Partial<Parameters<typeof createHistoryPublisher>[0]> = {}) => {
    const instance = createHistoryPublisher({
      records,
      journal: local.history,
      deviceId: "device-a",
      owner: historyAccount,
      ...options,
    });
    publishers.push(instance);
    return instance;
  };
  const query = (options: Partial<Parameters<typeof createHistoryQueries>[0]> = {}) => {
    const instance = createHistoryQueries({
      records,
      projectId: "p",
      owner: historyAccount,
      deviceId: "device-a",
      relations: app.core.history,
      ...options,
    });
    queries.push(instance);
    return instance;
  };
  const stop = async () => {
    for (const instance of queries.splice(0)) instance.close();
    for (const instance of publishers.splice(0)) await instance.close();
    await records.close();
    connection.close();
  };
  return {
    root,
    get connection() {
      return connection;
    },
    get local() {
      return local;
    },
    get records() {
      return records;
    },
    publisher,
    query,
    register,
    owner,
    async privateDatabase() {
      const directory = join(home, "records", "p");
      const files = (await readdir(directory)).filter((name) => name.startsWith("private-") && name.endsWith(".db"));
      if (files.length !== 1) throw new Error("Expected one real private Records file");
      return join(directory, files[0]);
    },
    async file(id: string, bytes: Uint8Array, projectId = "p") {
      const path = join(root, `${id}.json`);
      await writeFile(path, bytes);
      return local.files.insert({
        id,
        project_id: projectId,
        file_name: `${id}.json`,
        file_kind: "session",
        storage_path: path,
        size_bytes: bytes.byteLength,
        hash: createHash("sha256").update(bytes).digest("hex"),
        mime_type: "application/json",
      });
    },
    async reopen() {
      await stop();
      connection = openSqliteDatabase({ home, experimental: true });
      local = createSqliteCoreServices(connection.db);
      app = await create();
      records = app.records;
      await register();
    },
    async close() {
      try {
        await stop();
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  };
};
