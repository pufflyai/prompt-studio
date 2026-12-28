import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectExtensionId } from "../services/extension-instances/project-extension-row";
import { openCore } from "./core";

test("settings, skill overrides and automation choices stay bound to the installed project and retain creation time", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-prefs-"));
  try {
    let created: string;
    let instance: string;
    const owner = () => ({ project_id: "p", extension_instance_id: instance });
    const setting = () =>
      ({ owner_type: "extension_instance", owner_id: instance, extension_id: "sample.test", key: "color" }) as const;
    {
      using db = openCore(root, "create");
      const source = await db.installedExtensionSourcesDBService.register({
        extension_id: "sample.test",
        source_kind: "local_path",
        source_path: "/sample",
        display_name: "Sample",
        install_name: "sample.test",
      });
      instance = projectExtensionId("p", source.id);
      for (const id of ["p", "q"]) {
        await db.projectsDBService.create({ id, name: "Project" });
        await db.extensionInstancesDBService.create({
          installed_extension_id: source.id,
          scope_type: "project",
          scope_id: id,
        });
      }
      const settings = db.extensionSettingsDBService,
        skills = db.extensionSkillPreferencesDBService,
        automation = db.extensionAutomationPreferencesDBService;
      created = (await settings.setValue({ ...setting(), value_json: "red" })).created_at;
      await settings.setValue({ ...setting(), value_json: { color: "blue" } });
      await expect(settings.setValue({ ...setting(), extension_id: "another", value_json: "oops" })).rejects.toThrow();
      await expect(settings.setValue({ ...setting(), owner_id: "p", value_json: "oops" })).rejects.toThrow();
      await settings.setValue({ ...setting(), owner_type: "device_extension", value_json: "local" });
      const skill = { ...owner(), skill_key: "skill" };
      const one = await skills.set({
        ...skill,
        enabled: false,
        display_name_override: "Old",
        metadata_json: { tags: ["project"] },
      });
      expect(await skills.set({ ...skill, display_name_override: null })).toMatchObject({
        created_at: one.created_at,
        enabled: false,
        display_name_override: null,
        metadata_json: one.metadata_json,
      });
      await expect(skills.set({ ...skill, project_id: "q" })).rejects.toThrow();
      expect(await skills.list("q")).toEqual([]);
      const action = { ...owner(), automation_id: "action", enabled: true };
      const before = await automation.set(action);
      expect(await automation.set({ ...action, enabled: false })).toMatchObject({
        enabled: false,
        created_at: before.created_at,
      });
      expect(await automation.remove("q", instance, "action")).toBeFalse();
    }
    using next = openCore(root, "existing");
    const settings = next.extensionSettingsDBService,
      skills = next.extensionSkillPreferencesDBService,
      automation = next.extensionAutomationPreferencesDBService;
    expect(await settings.getValue(setting())).toMatchObject({ value_json: { color: "blue" }, created_at: created });
    expect((await settings.listValues(setting())).length).toBe(1);
    expect((await settings.getValue({ ...setting(), owner_type: "device_extension" }))?.value_json).toBe("local");
    expect(await settings.deleteValue(setting())).toBeTrue();
    expect(await settings.deleteValue(setting())).toBeFalse();
    expect(await skills.get("p", instance, "skill")).toMatchObject({ enabled: false });
    expect(await skills.remove("p", instance, "skill")).toBeTrue();
    expect(await skills.list("p")).toEqual([]);
    expect(await automation.list("p", instance)).toHaveLength(1);
    expect((await automation.get("p", instance, "action"))?.enabled).toBeFalse();
    expect(await automation.remove("p", instance, "action")).toBeTrue();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("webview limits count serialized UTF-8 bytes across scopes, including after replacement and restart", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-web-"));
  try {
    using db = openCore(root, "create");
    await db.projectsDBService.create({ id: "p", name: "Parent" });
    const web = db.webviewPreferencesDBService;
    const key = { extension_id: "ext", scope_type: "project", scope_id: "p", name: "0" };
    const full = "é".repeat(8191);
    await expect(web.set({ ...key, value_json: `${full}x` })).rejects.toThrow("16 KiB");
    for (let i = 0; i < 16; i++) await web.set({ ...key, name: String(i), value_json: full });
    const user = { ...key, scope_type: "user", scope_id: "" };
    using other = openCore(root, "existing");
    await expect(other.webviewPreferencesDBService.set({ ...user, value_json: 1 })).rejects.toThrow("256 KiB");
    expect(await web.get(user)).toBeUndefined();
    await web.set({ ...key, value_json: 1 });
    await other.webviewPreferencesDBService.set({ ...user, value_json: false });
    expect(await web.get(user)).toBe(false);
    await expect(web.set({ ...key, value_json: full })).rejects.toThrow("256 KiB");
    expect(await web.get(key)).toBe(1);
    await db.projectsDBService.hardDelete("p");
    expect(await web.get(key)).toBeUndefined();
    expect(await web.get(user)).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
