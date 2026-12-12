import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSqliteCoreServices,
  createSqliteSessionsAppService,
  createSqliteWorkspacesAppService,
  openSqliteDatabase,
} from "pstdio-db/sqlite";
import { EventBus } from "../../../features/sync/event-bus";
import { coreItemReference } from "../../records/references";
import { createAppRecordsServices } from "../../records/service";
import { refreshResourceAnchorEndpoints } from "../../resource-anchor-events";
import { historyItemId, historyOwnerKey } from "./identity";

const fixture = () => {
  const home = mkdtempSync(join(tmpdir(), "history-local-refresh-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const owner = { managerOrigin: "https://manager.example", accountId: "alice" };
  const manager = createAppRecordsServices({
    home,
    storageRoot: join(home, "storage"),
    local,
    deviceId: "home-device",
    privateOwner: async () => ({ owner, signal: new AbortController().signal }),
  });
  const cleanup = {
    onCleanupError: (error: unknown) => {
      throw error;
    },
    onRepaired: () => {},
  };
  const sessions = createSqliteSessionsAppService(connection.db, manager.core.links, cleanup);
  const workspaces = createSqliteWorkspacesAppService(connection.db, manager.core.links, cleanup);
  return {
    local,
    sessions,
    workspaces,
    manager,
    owner,
    async close() {
      await manager.records.close();
      connection.close();
      rmSync(home, { recursive: true, force: true });
    },
  };
};

test("foreign-device relation endpoints never refresh colliding local SQL rows", async () => {
  const f = fixture();
  try {
    await f.sessions.create({
      id: "collision",
      project_id: "p",
      title: "Local session",
      agent: "test",
      status: "completed",
    });
    await f.workspaces.createStandalone({ id: "target", project_id: "p", name: "Local workspace" });
    const bus = new EventBus();
    await refreshResourceAnchorEndpoints(
      bus,
      [
        {
          source: {
            type: "session",
            id: "collision",
            extensionId: "pstdio",
            projectId: "p",
            device: { ownerId: "alice", id: "foreign-device", name: "Other device" },
          },
          target: { type: "workspace", id: "target", extensionId: "pstdio", projectId: "p" },
        },
      ],
      { session: (id) => f.sessions.get(id), workspace: (id) => f.workspaces.get(id) },
    );
    expect(bus.getSince(0).map(({ table }) => table)).toEqual(["workspaces"]);
  } finally {
    await f.close();
  }
});

test("session removal keeps a foreign changed-source hint without returning a colliding home session", async () => {
  const f = fixture();
  try {
    for (const id of ["target", "collision"])
      await f.sessions.create({ id, project_id: "p", title: id, agent: "test", status: "completed" });
    const target = coreItemReference("core", "history-session", historyItemId("session", "home-device", "target"));
    await f.manager.records
      .forOwner({ projectId: "p", ownerId: "core", space: { type: "private", userId: historyOwnerKey(f.owner) } })
      .commit({
        operationId: "foreign-context",
        edits: [
          {
            id: historyItemId("session", "foreign-device", "collision"),
            kind: "history-session",
            set: {
              "/localSource": { kind: "session", entityId: "collision", deviceId: "foreign-device" },
              "/links": {
                [`context:${target.target}`]: {
                  ...target.details,
                  targetDeviceId: "home-device",
                  target: { type: "session", id: "target", extensionId: "pstdio", projectId: "p" },
                },
              },
            },
          },
        ],
      });
    const removed = await f.sessions.remove("target", async () => undefined);
    expect(removed.status).toBe("removed");
    if (removed.status !== "removed") throw new Error("Expected removed session");
    expect(removed.sessionSources).toEqual([]);
    expect(removed.changes[0]?.source.device).toMatchObject({ ownerId: "alice", id: "foreign-device" });
    expect(f.local.sessions.get("collision")?.title).toBe("collision");
  } finally {
    await f.close();
  }
});
