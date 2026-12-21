import { expect } from "bun:test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { jsonSchema } from "pst-sync-contracts";
import { z } from "zod";
import { nativeAccountFile } from "../../services/account/native-account";
import { createNativeStore } from "../../services/account/native-store";
import { historyItemId, historyOwnerKey } from "../../services/core-records/history/identity";
import {
  historyQueueSchema,
  historySessionSchema,
  historyWorkspaceSchema,
} from "../../services/core-records/history/kinds";
import type { SharedQueue } from "../../services/personal-history/queue-snapshot";
import { createPersonalHistoryStore } from "../../services/personal-history/store";
import { openTestApp, type TestAppOptions } from "../../test-utils/create-test-app";
import { testProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { createMemoryConnectionSecretStore } from "../extensions/connection-secret-store";
import { legacyStorage } from "../legacy-storage";

export type RemoteHosts = { source: EndpointApp; target: EndpointApp; root: string; accountFile: string };

// Only the receiving host uses its account. The other host handles local
// device commands with its own database, storage, and test harness registry.
export const testRemoteSession = (
  name: string,
  run: (hosts: RemoteHosts) => Promise<void>,
  harnessRegistry?: () => TestAppOptions["harnessRegistry"],
) => {
  testProjectHome(name, async ({ open, root, home, mode, databasePath, storageRoot }) => {
    const targetHome = join(root, "peer");
    await mkdir(targetHome);
    process.env.PSTDIO_HOME = targetHome;
    const target = await openTestApp({
      databasePath: join(targetHome, "pstdio.db"),
      storageRoot: join(targetHome, "storage"),
      harnessRegistry: harnessRegistry?.(),
      connectionSecretStore: createMemoryConnectionSecretStore(),
    });
    try {
      await target.startupSettled;
      expect(target.deps.extensionApiMode.storage).toBe(mode.storage);
      process.env.PSTDIO_HOME = home;
      const source = await open();
      try {
        await source.startupSettled;
        await run({ source, target, root, accountFile: nativeAccountFile(databasePath, storageRoot) });
      } finally {
        await source.close();
      }
    } finally {
      process.env.PSTDIO_HOME = targetHome;
      await target.close();
    }
  });
};

type SessionRow = Awaited<ReturnType<EndpointApp["deps"]["sessionService"]["create"]>>;
type WorkspaceRow = Awaited<ReturnType<EndpointApp["deps"]["workspaceService"]["createStandalone"]>>;

export const remoteHistory = async (hosts: RemoteHosts, projectId: string, deviceName: string) => {
  const { source, target, accountFile } = hosts;
  const { deps } = source;
  const login = {
    accountId: "owner",
    deviceId: (await deps.environmentService.get()).environmentId,
    token: "fixture-device-credential",
    managerOrigin: "https://127.0.0.1:1",
    relayOrigin: "https://127.0.0.1:1",
  };
  const { environmentId: targetId } = await target.deps.environmentService.get();
  expect(targetId).not.toBe(login.deviceId);
  await deps.personalHistoryService.refreshIdentity();
  await createNativeStore(accountFile).save(login);
  await deps.personalHistoryService.refreshIdentity();
  if (deps.extensionApiMode.storage === "legacy") {
    const storage = legacyStorage(deps);
    const history = createPersonalHistoryStore({
      ...login,
      projectId,
      documents: storage.documents,
      index: storage.personalHistoryIndex,
      logs: storage.logs,
      files: deps.personalHistoryService.logs,
    });
    const device = { id: targetId, ownerId: login.accountId, name: deviceName };
    return {
      targetId,
      session: (row: SessionRow) => history.writeRecords("sessions", device, [{ ...row, workspace_id: null }]),
      workspace: (row: WorkspaceRow) => history.writeRecords("workspaces", device, [row]),
      queue: (id: string, requests: SharedQueue) => history.writeRecords("queues", device, [{ id, requests }]),
    };
  }
  const userId = historyOwnerKey(login);
  const records = deps.recordsService!.forOwner({ projectId, ownerId: "core", space: { type: "private", userId } });
  const identity = (entityId: string) => ({ projectId, deviceId: targetId, userId, entityId, revision: 1 });
  const save = (kind: "session" | "queue" | "workspace", id: string, replace: Record<string, unknown>) =>
    records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          id: historyItemId(kind, targetId, id),
          kind: `history-${kind}`,
          replace: z.record(z.string(), jsonSchema).parse(replace),
        },
      ],
    });
  return {
    targetId,
    session: (row: SessionRow) =>
      save(
        "session",
        row.id,
        historySessionSchema.parse({
          ...identity(row.id),
          updatedAt: row.updated_at,
          archived: row.archived,
          workspaceId: null,
          transcript: null,
          row: { ...row, workspace_id: null },
        }),
      ),
    workspace: (row: WorkspaceRow) =>
      save(
        "workspace",
        row.id,
        historyWorkspaceSchema.parse({
          ...identity(row.id),
          updatedAt: row.updated_at,
          archived: row.archived,
          startupLog: null,
          row,
        }),
      ),
    queue: (id: string, requests: SharedQueue) =>
      save("queue", id, historyQueueSchema.parse({ ...identity(id), requests })),
  };
};
