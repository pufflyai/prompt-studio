import { describe, expect } from "bun:test";
import { eq } from "drizzle-orm";
import { workspaces } from "pst-db";
import { workspaces as sqliteWorkspaces } from "pst-db/sqlite";
import { saveTestView, testProjectServices } from "./project-services.test-fixture";

describe("createSyncService", () => {
  describe("cascadeDeletes", () => {
    testProjectServices("lists project dependents before the project", async ({ store, syncService }) => {
      const project = await store.projects.create({ name: "cascade-test" });
      const notification = await store.notifications.create({
        project_id: project.id,
        source: "core",
        origin: "system",
        title: "Needs review",
        kind: "needs_review",
      });

      const deletes = await syncService.cascadeDeletes("projects", project.id);

      expect(deletes).toContainEqual({ table: "notifications", id: notification.id });
      expect(deletes.at(-1)).toEqual({ table: "projects", id: project.id });
    });

    testProjectServices("lists nothing for a missing row", async ({ syncService }) => {
      expect(await syncService.cascadeDeletes("projects", "non-existent-id")).toEqual([]);
    });
  });
});

testProjectServices(
  "snapshots shared board views and lists their project cascade deletions",
  async ({ store, syncService: sync }) => {
    const project = await store.projects.create({ name: "Shared snapshot" });
    const source = await store.sources.register({
      install_name: "boards",
      extension_id: "test.boards",
      display_name: "Boards",
      source_kind: "local_path",
      source_path: "/snapshot-boards",
    });
    await store.instances.create({
      installed_extension_id: source.id,
      scope_type: "project",
      scope_id: project.id,
    });
    const view = await saveTestView(store, project.id, source.extension_id);
    const state = await sync.getFullState();
    const { defaultId } = view;
    expect(state.board_views).toContainEqual(expect.objectContaining({ id: view.id }));
    expect(state.board_default_views).toContainEqual(
      expect.objectContaining({ id: defaultId, default_view_id: view.id }),
    );
    expect(state.board_views.every((row) => !("is_default" in (row as object)))).toBe(true);
    const native = await saveTestView(store, project.id, null);
    const withBuiltin = await sync.getFullState();
    expect(withBuiltin.board_default_views).toContainEqual(
      expect.objectContaining({ id: native.defaultId, default_view_id: native.id }),
    );
    const deletes = await sync.cascadeDeletes("projects", project.id);
    expect(deletes).toContainEqual({ table: "board_default_views", id: native.defaultId });
    expect(deletes).toContainEqual({ table: "board_views", id: view.id });
    expect(deletes).toContainEqual({ table: "board_default_views", id: defaultId });
  },
);

testProjectServices(
  "workspace link snapshots and deletions follow the session FK without deleting its session",
  async ({ store, syncService: sync }) => {
    const project = await store.projects.create({ name: "Workspace FK snapshot" });
    const workspace = await store.workspaces.create({ project_id: project.id, shorthand_base: "CURRENT" });
    const sessionService = store.sessions;
    const session = await sessionService.create({
      project_id: project.id,
      title: "Retained session",
      agent: "codex",
      status: "completed",
    });
    const link = await store.workspaceSessions.link(workspace.id, session.id);
    const before = await sync.getFullState();
    expect(before.workspace_sessions).toEqual([link]);
    expect(before.sessions).toContainEqual(session);
    const removedWorkspace = await sync.cascadeDeletes("workspaces", workspace.id);
    expect(removedWorkspace).toContainEqual({ table: "workspace_sessions", id: link.id });
    expect(removedWorkspace).not.toContainEqual({ table: "sessions", id: session.id });
    expect(removedWorkspace.at(-1)).toEqual({ table: "workspaces", id: workspace.id });
    expect(await sync.cascadeDeletes("sessions", session.id)).toContainEqual({
      table: "workspace_sessions",
      id: link.id,
    });
    expect(await sync.cascadeDeletes("projects", project.id)).toContainEqual({
      table: "workspace_sessions",
      id: link.id,
    });
    if ("db" in store) await store.db.delete(workspaces).where(eq(workspaces.id, workspace.id));
    else store.sqliteDb.delete(sqliteWorkspaces).where(eq(sqliteWorkspaces.id, workspace.id)).run();
    const after = await sync.getFullState();
    expect(after.workspace_sessions).toEqual([]);
    expect(after.sessions).toContainEqual(session);
  },
);
