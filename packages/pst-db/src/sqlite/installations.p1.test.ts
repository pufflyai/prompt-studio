import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectExtensionId } from "../services/extension-instances/project-extension-row";
import { openCore } from "./core";

test("source registration, project membership and settings have distinct identities", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-source-"));
  try {
    using home = openCore(root, "create");
    const sources = home.installedExtensionSourcesDBService;
    const instances = home.extensionInstancesDBService;
    const descriptor = {
      extension_id: "sample.test",
      install_name: "sample.test",
      display_name: "Test",
      source_kind: "local_path" as const,
      source_path: "/generated/test",
    };
    const source = await sources.register(descriptor);
    expect(source.id).not.toBe(source.extension_id);
    expect(source.status).toBe("pending");
    await expect(sources.register(descriptor)).rejects.toThrow();
    const create = (scope_id: string) =>
      instances.create({ scope_type: "project", scope_id, installed_extension_id: source.id });
    await expect(create("missing")).rejects.toThrow();
    for (const id of ["p", "q"]) await home.projectsDBService.create({ id, name: id });
    const p = await create("p");
    const q = await create("q");
    expect(p.id).toBe(projectExtensionId("p", source.id));
    await expect(create("p")).rejects.toThrow();
    await expect(sources.remove(source.id)).rejects.toThrow();
    expect(await instances.get("p")).toBeNull();
    const input = {
      owner_type: "extension_instance" as const,
      owner_id: p.id,
      extension_id: descriptor.extension_id,
      key: "layout",
    };
    await home.extensionSettingsDBService.setValue({ ...input, value_json: "compact" });
    await expect(
      home.extensionSettingsDBService.setValue({ ...input, extension_id: source.id, value_json: "other" }),
    ).rejects.toThrow();
    await instances.update(p.id, { enabled: false });
    using other = openCore(root, "existing");
    expect(await other.extensionInstancesDBService.get(p.id)).toMatchObject({ enabled: false });
    expect(await other.extensionInstancesDBService.get(q.id)).toMatchObject({ enabled: true });
    expect((await other.extensionSettingsDBService.getValue(input))?.value_json).toBe("compact");
    expect(await other.extensionSettingsDBService.getValue({ ...input, owner_id: q.id })).toBeNull();
    await expect(instances.remove(p.id)).rejects.toThrow();
    await home.extensionSettingsDBService.deleteValue(input);
    expect((await instances.remove(p.id))?.id).toBe(p.id);
    expect(await instances.remove(p.id)).toBeNull();
    expect(await instances.list({ installed_extension_id: source.id })).toEqual([q]);
    await instances.remove(q.id);
    expect(await sources.remove(source.id)).toBeTrue();
    expect(await sources.list()).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
