import { expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { WorkspaceNameConflictError, WorkspaceNotRenameableError } from "pstdio-api-contracts";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { workspaces } from "../db/schemas.sqlite";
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

test("local roots retain archived copies and exclude removed, remote and unbound workspaces", async () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    local.projects.create({ id: "roots", name: "Project" });
    const service = createSqliteWorkspaceLocalService(connection.db);
    const create = (name: string, root_path?: string) =>
      service.create({ project_id: "roots", shorthand_base: "P", name, root_path });
    await create("Local", "/owned/local");
    const archived = await create("Archived", "/owned/archived");
    await service.archive(archived.id);
    const removed = await create("Removed", "/owned/removed");
    await service.softDelete(removed.id);
    const remote = await create("Remote", "/owned/remote");
    connection.db.update(workspaces).set({ execution_kind: "remote" }).where(eq(workspaces.id, remote.id)).run();
    await create("Unbound");
    expect((await service.listLocalRoots()).sort()).toEqual(["/owned/archived", "/owned/local"]);
  } finally {
    connection.close();
  }
});
