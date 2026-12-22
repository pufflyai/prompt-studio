import { expect, spyOn, test } from "bun:test";
import {
  createExtensionInstancesDBService,
  createInstalledExtensionSourcesDBService,
  createSqliteExtensionAutomationPreferencesAppService,
  createSqliteExtensionConnectionsAppService,
  createSqliteExtensionSettingsAppService,
  createSqliteExtensionSkillPreferencesAppService,
  createSqliteWebviewPreferencesAppService,
} from "pst-db/sqlite";
import { createSqliteRecordsFixture } from "../test-utils/sqlite-records.fixture";

test("project settings keep their canonical owner and creation identity when a local provider changes", async () => {
  const state = createSqliteRecordsFixture();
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

test("connection metadata resolves exact credential origins and repairs an interrupted cross-file removal after reopen", async () => {
  const state = createSqliteRecordsFixture();
  try {
    let connections = createSqliteExtensionConnectionsAppService(state.connection.db, state.core.preferences);
    const key = { projectId: "p", extensionId: "example.tools", contributionId: "api" };
    const input = {
      ...key,
      baseUrl: "https://first.example/api",
      authType: "bearer" as const,
      secretRef: "secret:first",
    };
    const first = await connections.upsert(input);
    expect(first.secret_ref).toBe("secret:first");
    await connections.recordCheck(
      key,
      { ok: true, status: 200, error: null, checkedAt: "2026-12-01T00:00:00.000Z" },
      first,
    );
    expect((await connections.get(key))?.last_check_json?.ok).toBe(true);
    const changed = await connections.upsert({ ...input, baseUrl: "https://other.example/api", secretRef: undefined });
    expect(changed.id).toBe(first.id);
    expect(changed.secret_ref).toBeNull();
    expect(changed.last_check_json).toBeNull();
    await connections.upsert(input);
    const remove = state.core.preferences.remove;
    spyOn(state.core.preferences, "remove").mockImplementation(async (address) => {
      const row = await remove(address);
      if (address.key === "connection:api") throw new Error("Lost config removal acknowledgement");
      return row;
    });
    await expect(connections.remove(key)).rejects.toThrow("Lost config removal acknowledgement");
    expect((await connections.credentials.get(key))?.secret_ref).toBe("secret:first");
    await state.restart();
    connections = createSqliteExtensionConnectionsAppService(state.connection.db, state.core.preferences);
    await connections.recover();
    expect(await connections.get(key)).toBeNull();
    expect(await connections.credentials.get(key)).toBeNull();
    expect(await connections.listByProject("p")).toEqual([]);
  } finally {
    await state.close();
  }
});

test("shared and global connection sign-ins stay distinct and old removal receipts preserve newer credentials", async () => {
  const state = createSqliteRecordsFixture();
  try {
    let connections = createSqliteExtensionConnectionsAppService(state.connection.db, state.core.preferences);
    const project = { projectId: "p", extensionId: "example.tools", contributionId: "api" };
    const global = { ...project, projectId: null };
    const configuration = { baseUrl: "https://server.example/api", authType: "bearer" as const };
    await connections.upsert({ ...project, ...configuration, secretRef: "shared", credentialProjectId: null });
    await connections.upsert({ ...global, ...configuration, secretRef: "global" });
    expect((await connections.get(project))?.secret_ref).toBe("shared");
    expect((await connections.get(global))?.secret_ref).toBe("global");
    expect((await connections.listAll()).map(({ project_id }) => project_id)).toEqual([null, "p"]);
    expect(await connections.removeCredentialAtOrigin(project, "https://server.example")).toEqual({
      status: "ambiguous",
    });
    expect(await connections.removeCredentialAtOrigin(project, "https://server.example", "global")).toEqual({
      status: "removed",
      secretRef: "global",
    });
    expect((await connections.get(project))?.secret_ref).toBe("shared");
    await connections.upsert({ ...project, ...configuration, secretRef: "old-project", credentialProjectId: "p" });
    const remove = state.core.preferences.remove;
    spyOn(state.core.preferences, "remove").mockImplementation(async (key) => {
      const result = await remove(key);
      if (key.key === "connection:api") throw new Error("Interrupted after record removal");
      return result;
    });
    await expect(connections.remove(project)).rejects.toThrow("Interrupted after record removal");
    await connections.credentials.upsert({
      ...project,
      provider: "https://server.example",
      authType: "bearer",
      secretRef: "new-project",
    });
    await state.restart();
    connections = createSqliteExtensionConnectionsAppService(state.connection.db, state.core.preferences);
    await connections.recover();
    expect((await connections.credentials.get(project))?.secret_ref).toBe("new-project");
    await connections.upsert({ ...project, ...configuration });
    expect((await connections.get(project))?.secret_ref).toBe("new-project");
  } finally {
    await state.close();
  }
});

test("webview quota is one atomic owner budget across device and project scopes, apart from other preference families", async () => {
  const state = createSqliteRecordsFixture();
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
  const state = createSqliteRecordsFixture();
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

test("connection recovery skips a project marked for deletion before file cleanup finishes", async () => {
  const state = createSqliteRecordsFixture();
  try {
    let connections = createSqliteExtensionConnectionsAppService(state.connection.db, state.core.preferences);
    const key = { projectId: "p", extensionId: "example.tools", contributionId: "api" };
    const configuration = { baseUrl: "https://server.example/api", authType: "bearer" as const };
    await connections.upsert({ ...key, ...configuration, secretRef: "project" });
    await connections.upsert({ ...key, projectId: null, ...configuration, secretRef: "global" });
    spyOn(state.core.preferences, "remove").mockRejectedValueOnce(new Error("Interrupted removal"));
    await expect(connections.remove(key)).rejects.toThrow("Interrupted removal");
    expect(state.local.projects.remove("p")).toBe(true);
    await state.restart();
    connections = createSqliteExtensionConnectionsAppService(state.connection.db, state.core.preferences);
    await connections.recover();
    expect(await connections.credentials.get(key)).toBeNull();
    expect(await connections.get(key)).toBeNull();
    expect(await connections.listByProject("p")).toEqual([]);
    expect(await connections.listByExtension("p", key.extensionId)).toEqual([]);
    expect(await connections.remove(key)).toBeNull();
    expect((await connections.listAll()).map((row) => row.secret_ref)).toEqual(["global"]);
  } finally {
    await state.close();
  }
});
