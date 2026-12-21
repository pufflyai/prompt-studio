import { expect } from "bun:test";
import {
  createExtensionAutomationPreferencesDBService,
  createExtensionSettingsDBService,
  createExtensionSkillPreferencesDBService,
} from "pst-db";
import { expectRejection } from "../test-utils/expect-rejection";
import { createExtensionService } from "./extension-service";
import { testProjectServices } from "./project-services.test-fixture";

testProjectServices(
  "provider activation replaces the old sync identity and retains stable owned files",
  async ({ store, projectService, eventBus, syncService }) => {
    const project = await projectService.create({ name: "Activation" });
    const { sources, instances, extensionFiles: files } = store;
    const before = await sources.register({
      install_name: "previous",
      extension_id: "example.tool",
      display_name: "Previous",
      source_kind: "registry",
      source_path: "/previous",
    });
    const after = await sources.register({
      install_name: "replacement",
      extension_id: "example.tool",
      display_name: "Replacement",
      source_kind: "registry",
      source_path: "/replacement",
    });
    const original = await instances.create({
      installed_extension_id: before.id,
      scope_type: "project",
      scope_id: project.id,
      config_json: { saved: true },
    });
    const stamp = new Date().toISOString();
    await store.files.insert({
      id: "saved-file",
      project_id: project.id,
      file_name: "Saved.md",
      file_kind: "extension",
      storage_path: "/unavailable/saved-file",
      mime_type: "text/markdown",
      size_bytes: 0,
      hash: null,
      created_at: stamp,
      updated_at: stamp,
    });
    await files.attach({
      project_id: project.id,
      extension_instance_id: original.id,
      file_id: "saved-file",
      scope_type: "resource",
      scope_id: "saved",
    });
    const skill =
      "db" in store
        ? createExtensionSkillPreferencesDBService(store.db)
        : store.state.app.extensionSkillPreferencesDBService;
    const automation =
      "db" in store
        ? createExtensionAutomationPreferencesDBService(store.db)
        : store.state.app.extensionAutomationPreferencesDBService;
    const settings =
      "db" in store ? createExtensionSettingsDBService(store.db) : store.state.app.extensionSettingsDBService;
    await skill.set({
      project_id: project.id,
      extension_instance_id: original.id,
      skill_key: "choice",
      enabled: false,
    });
    await automation.set({
      project_id: project.id,
      extension_instance_id: original.id,
      automation_id: "choice",
      enabled: false,
    });
    await settings.setValue({
      owner_type: "extension_instance",
      owner_id: original.id,
      extension_id: "example.tool",
      key: "choice",
      value_json: "saved",
    });
    const service = createExtensionService({
      extensionInstancesService: instances,
      installedExtensionSourcesService: sources,
      extensionUserDataService: store.extensionUserDataService,
      eventBus,
      recovery: store.recovery,
      projectService,
    });
    const [result] = await service.activatePublishedExtensions([
      {
        projectId: project.id,
        instanceId: original.id,
        enabled: true,
        beforeActivate: async () => {},
        source: { kind: "existing", id: after.id },
      },
    ]);
    expect(result!.instance.id).not.toBe(original.id);
    expect(result!.instance.config_json).toEqual({ saved: true });
    expect(await instances.get(original.id)).toBeNull();
    await expectRejection(
      settings.setValue({
        owner_type: "extension_instance",
        owner_id: original.id,
        extension_id: "example.tool",
        key: "stale",
        value_json: "must not become orphaned",
      }),
    ).toThrow("db" in store ? "Extension instance not found" : "Extension setting owner not found");
    expect((await skill.get(project.id, result!.instance.id, "choice"))?.enabled).toBe(false);
    expect((await automation.get(project.id, result!.instance.id, "choice"))?.enabled).toBe(false);
    expect(
      (
        await settings.getValue({
          owner_type: "extension_instance",
          owner_id: result!.instance.id,
          extension_id: "example.tool",
          key: "choice",
        })
      )?.value_json,
    ).toBe("saved");
    const events = eventBus.getSince(0).filter((event) => event.table === "extension_instances");
    expect(events.map((event) => [event.op, (event.data as { id: string }).id])).toEqual([
      ["delete", original.id],
      ["set", result!.instance.id],
    ]);
    expect((await syncService.getFullState()).extension_instances).toEqual([result!.instance]);
    expect(
      (
        await files.list({
          project_id: project.id,
          extension_instance_id: result!.instance.id,
          scope_type: "resource",
          scope_id: "saved",
        })
      ).map((file) => file.id),
    ).toEqual(["saved-file"]);
    const retained = await instances.create({
      installed_extension_id: before.id,
      scope_type: "project",
      scope_id: project.id,
      enabled: false,
    });
    await skill.set({ project_id: project.id, extension_instance_id: retained.id, skill_key: "choice", enabled: true });
    const switchBack = () =>
      service.activatePublishedExtensions([
        {
          projectId: project.id,
          instanceId: result!.instance.id,
          enabled: true,
          beforeActivate: async () => {},
          source: { kind: "existing", id: before.id },
        },
      ]);
    if ("db" in store) {
      // The old instance retains its own preference row, which conflicts on reuse.
      await instances.remove(retained.id);
      const eventCount = eventBus.seq;
      await expectRejection(switchBack()).toThrow("Failed query");
      expect((await skill.get(project.id, retained.id, "choice"))?.enabled).toBe(true);
      expect((await skill.get(project.id, result!.instance.id, "choice"))?.enabled).toBe(false);
      expect(await instances.get(result!.instance.id)).toEqual(result!.instance);
      expect(await sources.get(before.id)).not.toBeNull();
      expect(eventBus.getSince(eventCount)).toEqual([]);
      return;
    }
    // Both SQLite providers point to one extension-owned preference. The instance
    // identity is still unique, so claiming it while occupied must roll back.
    expect((await skill.get(project.id, result!.instance.id, "choice"))?.enabled).toBe(true);
    const eventCount = eventBus.seq;
    await expectRejection(switchBack()).toThrow(/Failed query|UNIQUE constraint/);
    expect(await instances.get(result!.instance.id)).toEqual(result!.instance);
    expect(await instances.get(retained.id)).toEqual(retained);
    expect(eventBus.getSince(eventCount)).toEqual([]);
    await instances.remove(retained.id);
    expect(await skill.get(project.id, retained.id, "choice")).toBeNull();
    const [restored] = await switchBack();
    expect(restored!.instance.id).toBe(original.id);
    expect((await skill.get(project.id, original.id, "choice"))?.enabled).toBe(true);
    expect((await automation.get(project.id, original.id, "choice"))?.enabled).toBe(false);
    expect(
      await files.getOwnedFile({ project_id: project.id, extension_instance_id: original.id, file_id: "saved-file" }),
    ).not.toBeNull();
    expect((await syncService.getFullState()).extension_instances).toEqual([restored!.instance]);
  },
);
