import { describe, expect } from "bun:test";
import { applySyncEvent, type SyncWriterProvider } from "@pstdio/sdk/client";
import { eq } from "drizzle-orm";
import { createExtensionStorageDBService, projects } from "pst-db";
import { projects as sqliteProjects } from "pst-db/sqlite";
import type { EventBus } from "../features/sync/event-bus";
import { expectRejection } from "../test-utils/expect-rejection";
import { saveTestView, testProjectServices } from "./project-services.test-fixture";

const recordEvents = (eventBus: EventBus) => {
  const events: { table: string; op: string; data: unknown }[] = [];
  eventBus.subscribe((event) => events.push({ table: event.table, op: event.op, data: event.data }));
  return events;
};

describe("ProjectService", () => {
  testProjectServices(
    "failed initialization withdraws project rows already published by defaults",
    async ({ eventBus, projectService: service }) => {
      const id = crypto.randomUUID();
      const events = recordEvents(eventBus);
      await expectRejection(
        service.create({ id, name: "Failed setup" }, async () => {
          await service.setDefaults(id, { default_agent_id: "test.harness.agent" });
          throw new Error("Initialization failed");
        }),
      ).toThrow("Initialization failed");
      expect(await service.get(id)).toBeNull();
      expect(events).toEqual([
        { table: "projects", op: "set", data: expect.objectContaining({ id }) },
        { table: "projects", op: "delete", data: { id } },
      ]);
    },
  );

  testProjectServices(
    "published defaults do not make a project joinable before its early setup receipt",
    async ({ eventBus, projectService: service }) => {
      const id = crypto.randomUUID();
      const events = recordEvents(eventBus);
      await service.create({ id, name: "Project setup" }, async (_project, publishProject) => {
        await service.setDefaults(id, { default_agent_id: "test.harness.agent" });
        expect(events).toContainEqual({ table: "projects", op: "set", data: expect.objectContaining({ id }) });
        expect(service.isSettingUp(id)).toBe(true);
        expect(service.ongoingSetup(id)).toBeUndefined();
        publishProject();
        expect(service.ongoingSetup(id)).toBeInstanceOf(Promise);
      });
      expect(service.ongoingSetup(id)).toBeUndefined();
    },
  );

  testProjectServices("setDefaults publishes the changed project", async ({ eventBus, projectService: service }) => {
    const project = await service.create({ name: "Defaults" });
    const events = recordEvents(eventBus);

    await service.setDefaults(project.id, { default_agent_id: "test.harness.agent", default_agent_model: "model" });

    expect(events).toEqual([
      {
        table: "projects",
        op: "set",
        data: expect.objectContaining({
          id: project.id,
          default_agent_id: "test.harness.agent",
          default_agent_model: "model",
        }),
      },
    ]);
  });

  testProjectServices(
    "delete publishes every synced dependent after the rows are gone",
    async ({ store, syncService, eventBus, projectService: service }) => {
      const project = await service.create({ name: "Cascade" });
      const workspace = await store.workspaces.create({ project_id: project.id, shorthand_base: "WS" });
      const session = await store.sessions.create({
        project_id: project.id,
        title: "Session",
        agent: "test-agent",
      });
      const link = await store.workspaceSessions.link(workspace.id, session.id);
      const source = await store.sources.register({
        install_name: "lab",
        extension_id: "test.lab",
        display_name: "Lab",
        source_kind: "local_path",
        source_path: "/extensions/lab",
      });
      const instance = await store.instances.create({
        installed_extension_id: source.id,
        scope_type: "project",
        scope_id: project.id,
      });
      // Stable extension-owned views and instance settings must leave with their project.
      const view = await saveTestView(store, project.id, source.extension_id);
      if ("db" in store)
        await createExtensionStorageDBService(store.db).setKv({
          extension_instance_id: instance.id,
          scope_type: "project",
          scope_id: project.id,
          key: "state",
          value_json: {},
          project_id: project.id,
        });
      const before = await syncService.getFullState();
      expect(before.board_views).toContainEqual(expect.objectContaining({ id: view.id }));
      const events = recordEvents(eventBus);
      const projectRowsAtEmit: Promise<unknown[]>[] = [];
      // Query the stored rows from the listener to catch publication before the cascade commits.
      eventBus.subscribe(() => {
        projectRowsAtEmit.push(
          "db" in store
            ? Promise.resolve(store.db.select().from(projects).where(eq(projects.id, project.id)))
            : Promise.resolve(
                store.sqliteDb.select().from(sqliteProjects).where(eq(sqliteProjects.id, project.id)).all(),
              ),
        );
      });

      expect(await service.delete(project.id)).toBe(true);

      expect(events).toEqual(
        expect.arrayContaining([
          { table: "workspaces", op: "delete", data: { id: workspace.id } },
          { table: "sessions", op: "delete", data: { id: session.id } },
          { table: "workspace_sessions", op: "delete", data: { id: link.id } },
          {
            table: "extension_instances",
            op: "delete",
            data: expect.objectContaining({ id: instance.id, scope_type: "project", scope_id: project.id }),
          },
        ]),
      );
      const indexOf = (table: string) => events.findIndex((event) => event.table === table);
      expect(indexOf("board_views")).toBeLessThan(indexOf("extension_instances"));
      expect(events).toContainEqual({ table: "board_views", op: "delete", data: { id: view.id } });
      expect(events.at(-1)).toEqual({ table: "projects", op: "delete", data: { id: project.id } });
      expect(indexOf("workspace_sessions")).toBeLessThan(indexOf("workspaces"));
      for (const rows of await Promise.all(projectRowsAtEmit)) expect(rows).toEqual([]);
      expect(await store.instances.get(instance.id)).toBeNull();
      expect(events).toContainEqual({ table: "board_default_views", op: "delete", data: { id: view.defaultId } });
      const after = await syncService.getFullState();
      for (const rows of [
        after.board_views,
        after.board_default_views,
        after.workspace_sessions,
        after.workspaces,
        after.sessions,
        after.extension_instances,
        after.projects,
      ])
        expect(rows).toEqual([]);
    },
  );

  testProjectServices(
    "delete of a missing project publishes nothing",
    async ({ eventBus, projectService: service }) => {
      const events = recordEvents(eventBus);

      expect(await service.delete("missing")).toBe(false);

      expect(events).toEqual([]);
    },
  );
});

testProjectServices(
  "replaying a project deletion preserves the other project's views from the same tool",
  async ({ store, projectService: service, eventBus, syncService }) => {
    const one = await service.create({ name: "Retire" });
    const two = await service.create({ name: "Retain" });
    const source = await store.sources.register({
      install_name: "shared",
      extension_id: "test.shared",
      display_name: "Shared",
      source_kind: "local_path",
      source_path: "/extensions/shared",
    });
    for (const project of [one, two]) {
      await store.instances.create({ installed_extension_id: source.id, scope_type: "project", scope_id: project.id });
      await saveTestView(store, project.id, source.extension_id);
    }
    const before = await syncService.getFullState();
    const seq = eventBus.seq;
    const tables = new Map<string, Set<string>>();
    const writers: SyncWriterProvider = {
      getWriter(table) {
        const rows = tables.get(table) ?? new Set<string>();
        tables.set(table, rows);
        return {
          truncateAndWrite(items) {
            rows.clear();
            for (const item of items) rows.add(item.id);
          },
          upsert(row) {
            rows.add(row.id);
          },
          remove(id) {
            rows.delete(id);
          },
        };
      },
    };
    applySyncEvent("init", JSON.stringify({ tables: before, seq }), writers);
    expect(tables.get("board_default_views")?.size).toBe(2);
    expect(await service.delete(one.id)).toBe(true);
    // Replay only the events available to the client before any new snapshot.
    for (const event of eventBus.getSince(seq)) applySyncEvent(`sync:${event.op}`, JSON.stringify(event), writers);
    const after = await syncService.getFullState();
    for (const table of [
      "projects",
      "installed_extension_sources",
      "extension_instances",
      "board_views",
      "board_default_views",
    ]) {
      const ids = new Set(after[table].map((row) => (row as { id: string }).id));
      expect(ids.size).toBeGreaterThan(0);
      expect(tables.get(table)).toEqual(ids);
    }
    expect(tables.get("projects")).toEqual(new Set([two.id]));
  },
);
