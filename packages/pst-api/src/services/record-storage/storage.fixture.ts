import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { createAppRecordsServices } from "../records/service";

export const recordStorageFixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "record-storage-"));
  const home = join(root, "home");
  const connection = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  local.projects.create({ id: "q", name: "Other project" });
  const create = () =>
    createAppRecordsServices({ home, storageRoot: join(root, "bytes"), local, deviceId: "device" }).records;
  let records = create();
  const owner = { projectId: "p", ownerId: "example.files" };
  return {
    root,
    home,
    owner,
    connection,
    local,
    get records() {
      return records;
    },
    async reopen() {
      await records.close();
      records = create();
    },
    async close() {
      try {
        await records.close();
      } finally {
        connection.close();
        await rm(root, { recursive: true, force: true });
      }
    },
  };
};
