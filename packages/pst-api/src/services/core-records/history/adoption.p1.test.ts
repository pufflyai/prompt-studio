import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSqliteCoreServices,
  createSqliteWorkspacesAppService,
  type HistorySourceOwner,
  openSqliteDatabase,
} from "pstdio-db/sqlite";
import { createAppRecordsServices } from "../../records/service";

test("first sign-in adopts failed-preinsert descriptors and live journal sources", async () => {
  const home = mkdtempSync(join(tmpdir(), "history-adopt-preinsert-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const alice = { managerOrigin: "https://manager.example", accountId: "alice" };
  let active: HistorySourceOwner | undefined;
  const manager = createAppRecordsServices({
    home,
    storageRoot: join(home, "storage"),
    local,
    deviceId: "device-a",
    privateOwner: async () => active && { owner: active, signal: new AbortController().signal },
  });
  const workspaces = createSqliteWorkspacesAppService(connection.db, manager.core.links, {
    onCleanupError: (error) => {
      throw error;
    },
    onRepaired: () => {},
  });
  try {
    const input = { id: "retry", project_id: "p", name: "Retry" };
    await expect(
      workspaces.createStandalone(input, async () => {
        throw new Error("Insert stopped");
      }),
    ).rejects.toThrow("Insert stopped");
    expect(local.history.owner("workspace", "retry")).toBeNull();
    local.sessions.create({ id: "journal", project_id: "p", title: "Unclaimed journal source" });
    active = alice;
    await manager.core.history.reconcile("p");
    expect(local.history.owner("session", "journal")).toEqual({ projectId: "p", owner: alice });
    expect(local.history.owner("workspace", "retry")).toEqual({ projectId: "p", owner: alice });
    active = { ...alice, accountId: "bob" };
    await workspaces.createStandalone(input);
    expect(local.history.owner("workspace", "retry")).toEqual({ projectId: "p", owner: alice });
  } finally {
    await manager.records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
