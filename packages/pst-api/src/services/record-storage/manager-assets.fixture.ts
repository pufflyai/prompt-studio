import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createAppRecordsServices } from "../records/service";
import type { RecordsOwner } from "../records/types";
import type { assetRelayFixture } from "./asset-relay.fixture";

type Context = Awaited<ReturnType<ReturnType<typeof assetRelayFixture>["setup"]>>["context"];

export const managerAssetFixture = async (context: Context, owner: RecordsOwner) => {
  const root = await mkdtemp(join(tmpdir(), "manager-asset-relay-"));
  const home = join(root, "home");
  const storageRoot = join(root, "bytes");
  const connection = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: owner.projectId, name: "Asset project" });
  const deviceId = crypto.randomUUID();
  const device = await context.manager.registerDevice({
    accountId: context.scope.accountId,
    deviceId,
    name: "Asset manager",
    platform: "linux",
  });
  const access = await context.issue(device.token);
  const create = () => createAppRecordsServices({ home, storageRoot, local, deviceId });
  let manager = create();
  return {
    root,
    home,
    storageRoot,
    owner,
    access,
    deviceId,
    deviceCredential: device.token,
    local,
    get records() {
      return manager.records;
    },
    get core() {
      return manager.core;
    },
    async reopen(clearBytes = false) {
      await manager.records.close();
      if (clearBytes) await rm(join(storageRoot, "asset-bytes"), { recursive: true, force: true });
      manager = create();
    },
    async close() {
      try {
        await manager.records.close();
      } finally {
        connection.close();
        await rm(root, { recursive: true, force: true });
      }
    },
  };
};
