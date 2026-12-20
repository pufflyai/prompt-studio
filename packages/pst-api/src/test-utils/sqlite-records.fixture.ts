import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createAppRecordsServices } from "../services/records/service";

export const createSqliteRecordsFixture = () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-records-adapters-"));
  let connection = openSqliteDatabase({ home, experimental: true });
  let local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const open = () =>
    createAppRecordsServices({ home, storageRoot: join(home, "storage"), deviceId: "device-a", local });
  let manager = open();
  return {
    home,
    get connection() {
      return connection;
    },
    get local() {
      return local;
    },
    get core() {
      return manager.core;
    },
    get records() {
      return manager.records;
    },
    get recovery() {
      return manager.recovery;
    },
    get extensionData() {
      return manager.extensionData;
    },
    get nativeEngine() {
      return manager.nativeEngine;
    },
    async restart() {
      await manager.records.close();
      connection.close();
      connection = openSqliteDatabase({ home, experimental: true });
      local = createSqliteCoreServices(connection.db);
      manager = open();
    },
    async close() {
      try {
        await manager.records.close();
      } finally {
        connection.close();
        rmSync(home, { recursive: true, force: true });
      }
    },
  };
};
