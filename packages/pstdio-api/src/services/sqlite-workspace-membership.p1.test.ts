import { expect, test } from "bun:test";
import { createSqliteWorkspaceSessionsAppService } from "pstdio-db/sqlite";
import { createSqliteRecordsFixture } from "../test-utils/sqlite-records.fixture";

test("workspace membership uses its live local FK and real Records enrichment without altering session metadata", async () => {
  const state = createSqliteRecordsFixture();
  try {
    state.local.projects.create({ id: "q", name: "Other project" });
    state.local.workspaces.create({ id: "w", project_id: "p", name: "Workspace", workspace_shorthand: "WS1" });
    state.local.workspaces.create({ id: "other", project_id: "q", name: "Other", workspace_shorthand: "WS1" });
    const original = state.local.sessions.create({ id: "s", project_id: "p", title: "Session", status: "completed" });
    const membership = createSqliteWorkspaceSessionsAppService(state.connection.db, state.core.links);
    const link = await membership.link("w", "s");
    expect(link).toMatchObject({ id: "s", session_id: "s", workspace_id: "w", created_at: original.created_at });
    expect((await membership.getWorkspaceBySessionId("s"))?.id).toBe("w");
    expect((await membership.listByWorkspace("w")).map(({ id }) => id)).toEqual(["s"]);
    expect(await membership.listLinks("p")).toEqual([link]);
    expect(await membership.listAllLinks()).toEqual([link]);
    expect(await membership.activeWorkspaceIds()).toEqual([]);
    await expect(membership.link("other", "s")).rejects.toThrow("session project");
    await expect(membership.link("w", "s")).rejects.toThrow("already linked");
    const { workspace_id, ...row } = state.local.sessions.get("s")!;
    const { workspace_id: _previous, ...before } = original;
    expect(row).toEqual(before);
    expect(workspace_id).toBe("w");
    state.local.sessions.updateStatus("s", "in_progress");
    expect(await membership.activeWorkspaceIds()).toEqual(["w"]);
    expect(await membership.getWorkspaceBySessionId("missing")).toBeNull();
  } finally {
    await state.close();
  }
});
