import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createSqliteCoreServices,
  createSqliteSessionsAppService,
  createSqliteWorkspacesAppService,
  type HistorySourceOwner,
  openSqliteDatabase,
} from "pstdio-db/sqlite";
import { resolveHostResource } from "../../../features/extensions/command-environment/resource-resolution";
import { createAppRecordsServices } from "../../records/service";

test("ordinary local history anchors resolve through local services while history DTOs keep explicit device identity", async () => {
  const home = mkdtempSync(join(tmpdir(), "history-local-presentation-"));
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
  const cleanup = {
    onCleanupError: (error: unknown) => {
      throw error;
    },
    onRepaired: () => {},
  };
  const sessions = createSqliteSessionsAppService(connection.db, manager.core.links, cleanup);
  const workspaces = createSqliteWorkspacesAppService(connection.db, manager.core.links, cleanup);
  try {
    await workspaces.createStandalone({ id: "w", project_id: "p", name: "Workspace" });
    await sessions.create({ id: "s", project_id: "p", title: "Session", agent: "test", status: "completed" });
    await sessions.addAnchors("s", [{ type: "workspace", extensionId: "pstdio", id: "w" }]);
    const anchor = (await sessions.get("s"))!.anchors_json[0]!;
    expect(await resolveHostResource({ sessionService: sessions, workspaceService: workspaces }, anchor)).toMatchObject(
      { resource: { label: "Workspace", metadata: { workspaceReadOnly: false } } },
    );
    expect(anchor.device).toBeUndefined();
    active = alice;
    await manager.core.history.reconcile("p");
    const history = await manager.core.history.readHistoryAnchors({
      projectId: "p",
      kind: "session",
      entityId: "s",
      deviceId: "device-a",
      owner: alice,
    });
    expect(history[0]?.device).toMatchObject({ ownerId: "alice", id: "device-a" });
    expect((await sessions.get("s"))!.anchors_json[0]?.device).toBeUndefined();
  } finally {
    await manager.records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
