import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createExtensionInstancesDBService,
  createInstalledExtensionSourcesDBService,
  createSqliteCoreServices,
  createSqliteExtensionAutomationPreferencesAppService,
  createSqliteExtensionSettingsAppService,
  createSqliteExtensionSkillPreferencesAppService,
  createSqliteWebviewPreferencesAppService,
  openSqliteDatabase,
} from "pstdio-db/sqlite";
import { createAppRecordsServices } from "./records/service";

const fixture = () => {
  const home = mkdtempSync(join(tmpdir(), "sqlite-preference-adapters-"));
  const connection = openSqliteDatabase({ home, experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const manager = createAppRecordsServices({ home, storageRoot: join(home, "storage"), deviceId: "device-a", local });
  return {
    connection,
    local,
    core: manager.core,
    async close() {
      try {
        await manager.records.close();
      } finally {
        connection.close();
        rmSync(home, { recursive: true, force: true });
      }
    },
  };
};

test("project settings keep their canonical owner and creation identity when a local provider changes", async () => {
  const state = fixture();
  try {
    const instances = [];
    for (const id of ["a", "b"]) {
      const source = await createInstalledExtensionSourcesDBService(state.connection.db).register({
        extension_id: "example.tools",
        install_name: id,
        display_name: "Tools",
        source_kind: "local_path",
        source_path: `/tools-${id}`,
      });
      instances.push(
        await createExtensionInstancesDBService(state.connection.db).create({
          scope_id: "p",
          scope_type: "project",
          installed_extension_id: source.id,
        }),
      );
    }
    const settings = createSqliteExtensionSettingsAppService(state.connection.db, state.core.preferences);
    const owner = {
      owner_type: "extension_instance" as const,
      owner_id: instances[0]!.id,
      extension_id: "example.tools",
      key: "model",
    };
    const first = await settings.setValue({ ...owner, value_json: "first" });
    const next = { ...owner, owner_id: instances[1]!.id };
    expect(await settings.getValue(next)).toMatchObject({ value_json: "first", created_at: first.created_at });
    await settings.setValue({ ...next, value_json: "second" });
    expect(await settings.getValue(owner)).toMatchObject({ value_json: "second", created_at: first.created_at });
    expect((await settings.listValues(next)).map(({ key }) => key)).toEqual(["model"]);
    expect(await settings.deleteValue(next)).toBe(true);
    expect(await settings.getValue(owner)).toBeNull();
    await settings.setValue({ ...owner, value_json: "third" });
    expect((await settings.getValue(next))?.value_json).toBe("third");
  } finally {
    await state.close();
  }
});

test("webview quota is one atomic owner budget across device and project scopes, apart from other preference families", async () => {
  const state = fixture();
  try {
    const webviews = createSqliteWebviewPreferencesAppService(state.connection.db, state.core.preferences);
    const key = { extension_id: "example.tools", name: "large", scope_type: "project", scope_id: "p" };
    await expect(webviews.set({ ...key, value_json: "x".repeat(16385) })).rejects.toThrow("preference_too_large");
    await state.core.preferences.set({
      scope: "project",
      scopeId: "p",
      extensionId: key.extension_id,
      key: "setting:unrelated",
      sync: "team",
      value: "x".repeat(70000),
    });
    for (let i = 0; i < 15; i++)
      await webviews.set({
        ...key,
        name: String(i),
        scope_type: i % 2 ? "device" : "project",
        value_json: "x".repeat(16382),
      });
    const outcomes = await Promise.allSettled([
      webviews.set({ ...key, name: "last-a", value_json: "x".repeat(16382) }),
      webviews.set({ ...key, name: "last-b", scope_type: "device", value_json: "x".repeat(16382) }),
    ]);
    expect(outcomes.filter(({ status }) => status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter(({ status }) => status === "rejected")).toHaveLength(1);
    expect(await webviews.get(key)).toBeUndefined();
    await expect(webviews.set({ ...key, value_json: "extra" })).rejects.toThrow("preference_too_large");
    await webviews.set({ ...key, name: "0", value_json: "smaller" });
    await webviews.set({ ...key, value_json: "extra" });
    expect(await webviews.get(key)).toBe("extra");
    expect(await webviews.get({ ...key, scope_id: "missing-project" })).toBeUndefined();
  } finally {
    await state.close();
  }
});

test("project skill and automation choices survive provider changes without sharing project or contribution keys", async () => {
  const state = fixture();
  try {
    state.local.projects.create({ id: "q", name: "Other project" });
    const instances = [];
    for (const id of ["a", "b"]) {
      const source = await createInstalledExtensionSourcesDBService(state.connection.db).register({
        extension_id: "example.tools",
        install_name: id,
        display_name: "Tools",
        source_kind: "local_path",
        source_path: `/tools-${id}`,
      });
      instances.push(
        await createExtensionInstancesDBService(state.connection.db).create({
          scope_id: "p",
          scope_type: "project",
          installed_extension_id: source.id,
        }),
      );
    }
    const skills = createSqliteExtensionSkillPreferencesAppService(state.connection.db, state.core.preferences);
    const automations = createSqliteExtensionAutomationPreferencesAppService(
      state.connection.db,
      state.core.preferences,
    );
    const first = { project_id: "p", extension_instance_id: instances[0]!.id };
    const next = { ...first, extension_instance_id: instances[1]!.id };
    const original = await skills.set({
      ...first,
      skill_key: "build",
      enabled: false,
      description_override: "Person's choice",
    });
    await Promise.all([
      skills.set({ ...next, skill_key: "build", display_name_override: "Build it" }),
      skills.set({ ...first, skill_key: "build", metadata_json: { retained: true } }),
    ]);
    expect(await skills.get("p", next.extension_instance_id, "build")).toMatchObject({
      enabled: false,
      description_override: "Person's choice",
      display_name_override: "Build it",
      metadata_json: { retained: true },
      created_at: original.created_at,
    });
    expect(await skills.get("q", next.extension_instance_id, "build")).toBeNull();
    await automations.set({ ...first, automation_id: "nightly", enabled: false });
    expect(await automations.get("p", next.extension_instance_id, "nightly")).toMatchObject({ enabled: false });
    expect((await automations.list("p")).map(({ extension_instance_id }) => extension_instance_id).sort()).toEqual(
      instances.map(({ id }) => id).sort(),
    );
    expect(await skills.remove("p", first.extension_instance_id, "build")).toBe(true);
    expect(await skills.get("p", next.extension_instance_id, "build")).toBeNull();
    expect((await automations.list("p", next.extension_instance_id)).map(({ automation_id }) => automation_id)).toEqual(
      ["nightly"],
    );
  } finally {
    await state.close();
  }
});
