import { describe, expect } from "bun:test";
import { eq } from "drizzle-orm";
import { projects as sqliteProjects } from "pst-db/sqlite";
import { testProjectServices } from "../../services/project-services.test-fixture";
import { SYNCED_TABLES } from "./synced-tables";

describe("getFullState", () => {
  testProjectServices("returns empty arrays for fresh database", async ({ syncService }) => {
    const state = await syncService.getFullState();

    for (const table of SYNCED_TABLES) {
      expect(state[table]).toHaveLength(0);
    }
  });

  testProjectServices("returns inserted data", async ({ store, syncService }) => {
    const projectsService = store.projects;

    await projectsService.create({ name: "test-project" });

    const state = await syncService.getFullState();

    expect(state.projects).toHaveLength(1);
    expect((state.projects[0] as Record<string, unknown>).name).toBe("test-project");
  });

  testProjectServices("includes extension source and instance rows", async ({ store, syncService }) => {
    const projectsService = store.projects;
    const sourcesService = store.sources;
    const instancesService = store.instances;

    const project = await projectsService.create({ name: "extension-full-state-test" });
    const source = await sourcesService.register({
      install_name: "lab",
      extension_id: "pstdio.lab",
      display_name: "Lab",
      source_kind: "local_path",
      source_path: "/extensions/lab",
      status: "loaded",
    });
    const instance = await instancesService.create({
      installed_extension_id: source.id,
      scope_id: project.id,
      scope_type: "project",
    });

    const state = await syncService.getFullState();

    expect(state.installed_extension_sources).toContainEqual(expect.objectContaining({ id: source.id }));
    expect(state.extension_instances).toContainEqual(expect.objectContaining({ id: instance.id }));
  });

  testProjectServices("excludes soft-deleted rows", async ({ store, syncService }) => {
    const projectsService = store.projects;
    const project = await projectsService.create({ name: "soft-delete-test" });

    // The full SQLite app normally removes files and rows together. Exercise
    // the soft-deleted metadata that earlier homes may still contain.
    if ("sqliteDb" in store)
      store.sqliteDb
        .update(sqliteProjects)
        .set({ deleted_at: new Date().toISOString() })
        .where(eq(sqliteProjects.id, project.id))
        .run();
    else await projectsService.remove(project.id);
    const state = await syncService.getFullState();
    const syncedProjects = state.projects as { id: string }[];

    expect(syncedProjects.find((item) => item.id === project.id)).toBeUndefined();
  });
});
