import { expect, test } from "bun:test";
import { WorkspaceNameConflictError, WorkspaceNotRenameableError } from "pstdio-api-contracts";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "../sqlite-services/core-services";
import { createSqliteWorkspaceLocalService } from "./workspaces-local";

const historyOwner = { managerOrigin: "https://manager.example", accountId: "alice" };

test("local workspace IDs, defaults, names and deletion preserve project ownership and publication metadata", async () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    local.projects.create({ id: "p", name: "Project" });
    const service = createSqliteWorkspaceLocalService(connection.db);
    const first = await service.create({ id: "chosen", project_id: "p", shorthand_base: "P", name: "First" });
    expect(first).toMatchObject({ id: "chosen", workspace_shorthand: "P_A1" });
    await expect(service.create({ id: first.id, project_id: "p", shorthand_base: "P" })).rejects.toThrow();
    const second = await service.create({ project_id: "p", shorthand_base: "P", name: "Second" });
    expect(second.workspace_shorthand).toBe("P_A2");
    await expect(service.rename(second.id, "First")).rejects.toBeInstanceOf(WorkspaceNameConflictError);
    expect((await service.rename(second.id, " Updated "))?.name).toBe("Updated");
    const root = await service.createDefault({ project_id: "p", name: "Root" });
    await expect(service.rename(root.id, "Changed")).rejects.toBeInstanceOf(WorkspaceNotRenameableError);
    expect((await service.getDefault("p"))?.id).toBe(root.id);
    const live = local.history.change("workspace", first.id)!;
    expect(local.history.capture("workspace", first.id, live.revision, historyOwner)?.row?.id).toBe(first.id);
    await service.softDelete(first.id);
    const change = local.history.pending().find(({ id }) => id === first.id)!;
    expect(change).toMatchObject({ kind: "workspace", projectId: "p", deleted: true });
    expect(local.history.capture("workspace", first.id, change.revision, historyOwner)?.row?.id).toBe(first.id);
  } finally {
    connection.close();
  }
});
