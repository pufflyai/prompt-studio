import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { createDb } from "../../db/connection.pglite";
import { projects } from "../../db/schemas.pg";
import { createExtensionInstancesDBService } from "../extension-instances/extension-instances";
import { createInstalledExtensionSourcesDBService } from "../installed-extension-sources/installed-extension-sources";
import { createExtensionSettingsDBService } from "./extension-settings";

let close: (() => Promise<void>) | undefined;
let service: ReturnType<typeof createExtensionSettingsDBService>;
let installedExtensionId: string;
let instanceAId: string;
let instanceBId: string;
let db: Awaited<ReturnType<typeof createDb>>["db"];
let projectAId: string;

const nowTimestamp = () => new Date().toISOString();

beforeEach(async () => {
  const result = await createDb({ path: ":memory:" });
  close = result.close;
  db = result.db;
  service = createExtensionSettingsDBService(result.db);
  const sources = createInstalledExtensionSourcesDBService(result.db);
  const instances = createExtensionInstancesDBService(result.db);
  const timestamp = nowTimestamp();
  projectAId = crypto.randomUUID();
  const projectBId = crypto.randomUUID();

  await result.db.insert(projects).values([
    { id: projectAId, name: "A", shorthand: "A", created_at: timestamp, updated_at: timestamp },
    { id: projectBId, name: "B", shorthand: "B", created_at: timestamp, updated_at: timestamp },
  ]);

  const installed = await sources.register({
    install_name: "extension-lab",
    extension_id: "pstdio.extension-lab",
    display_name: "Extension Lab",
    source_kind: "local_path",
    source_path: "/extensions/extension-lab",
  });
  installedExtensionId = installed.id;

  const instanceA = await instances.create({
    installed_extension_id: installed.id,
    scope_type: "project",
    scope_id: projectAId,
  });
  const instanceB = await instances.create({
    installed_extension_id: installed.id,
    scope_type: "project",
    scope_id: projectBId,
  });
  instanceAId = instanceA.id;
  instanceBId = instanceB.id;
});

afterEach(async () => {
  try {
    await close?.();
  } finally {
    // Hooks recreate these owners; release closed engines between cases and files.
    close = undefined!;
    service = undefined!;
  }
});

describe("extension settings persistence", () => {
  test("project deletion removes project settings and preserves global settings", async () => {
    const project = {
      owner_type: "extension_instance" as const,
      owner_id: instanceAId,
      extension_id: "pstdio.extension-lab",
      key: "selected",
    };
    const global = { ...project, owner_type: "installed_extension" as const, owner_id: installedExtensionId };
    await service.setValue({ ...project, value_json: "project choice" });
    await service.setValue({ ...global, value_json: "global choice" });
    await db.delete(projects).where(eq(projects.id, projectAId));
    expect(await service.getValue(project)).toBeNull();
    expect((await service.getValue(global))?.value_json).toBe("global choice");
  });
  test("stores global values by installed source and project values by instance", async () => {
    await service.setValue({
      owner_type: "installed_extension",
      owner_id: installedExtensionId,
      extension_id: "pstdio.extension-lab",
      key: "model.default",
      value_json: "claude-sonnet-4",
    });
    await service.setValue({
      owner_type: "extension_instance",
      owner_id: instanceAId,
      extension_id: "pstdio.extension-lab",
      key: "counter.step",
      value_json: 2,
    });
    await service.setValue({
      owner_type: "extension_instance",
      owner_id: instanceBId,
      extension_id: "pstdio.extension-lab",
      key: "counter.step",
      value_json: 5,
    });

    await expect(
      service.getValue({
        owner_type: "installed_extension",
        owner_id: installedExtensionId,
        extension_id: "pstdio.extension-lab",
        key: "model.default",
      }),
    ).resolves.toMatchObject({ value_json: "claude-sonnet-4" });
    await expect(
      service.getValue({
        owner_type: "extension_instance",
        owner_id: instanceAId,
        extension_id: "pstdio.extension-lab",
        key: "counter.step",
      }),
    ).resolves.toMatchObject({ value_json: 2 });
    await expect(
      service.getValue({
        owner_type: "extension_instance",
        owner_id: instanceBId,
        extension_id: "pstdio.extension-lab",
        key: "counter.step",
      }),
    ).resolves.toMatchObject({ value_json: 5 });
  });

  test("handles concurrent writes to the same setting key", async () => {
    const key = {
      owner_type: "installed_extension" as const,
      owner_id: installedExtensionId,
      extension_id: "pstdio.extension-lab",
      key: "model.default",
    };

    await expect(
      Promise.all([
        service.setValue({ ...key, value_json: "claude-sonnet-4" }),
        service.setValue({ ...key, value_json: "claude-opus-4" }),
      ]),
    ).resolves.toHaveLength(2);

    const stored = await service.getValue(key);
    expect(stored?.value_json === "claude-sonnet-4" || stored?.value_json === "claude-opus-4").toBe(true);
  });
});

test("two projects cannot silently overwrite the same device setting", async () => {
  const key = {
    owner_type: "device_extension" as const,
    owner_id: "pstdio.extension-lab",
    extension_id: "pstdio.extension-lab",
    key: "shared",
  };
  const writes = await Promise.allSettled(
    ["a", "b"].map((id) => service.setValue({ ...key, value_json: [id], guard: { expected: [], fallback: [] } })),
  );
  expect(writes.filter((write) => write.status === "fulfilled")).toHaveLength(1);
  const current = (await service.getValue(key))!.value_json;
  await expect(service.setValue({ ...key, value_json: [], guard: { expected: [], fallback: [] } })).rejects.toThrow(
    "changed",
  );
  await service.setValue({ ...key, value_json: ["edited"], guard: { expected: current, fallback: [] } });
  expect((await service.getValue(key))!.value_json).toEqual(["edited"]);
});
