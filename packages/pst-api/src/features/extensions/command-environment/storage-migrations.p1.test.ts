import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { createTestApp } from "../../../test-utils/create-test-app";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { createStorageApi } from "./storage";

const withStorage = async (
  check: (create: (signal?: AbortSignal) => ReturnType<typeof createStorageApi>) => Promise<void>,
) => {
  const root = mkdtempSync(join(tmpdir(), "storage-migration-scope-"));
  const app = await createTestApp();
  try {
    const source = join(root, "source");
    mkdirSync(source);
    writeFileSync(
      join(source, "package.json"),
      JSON.stringify({
        name: "scope",
        publisher: "test",
        version: "1.0.0",
        main: "./extension.ts",
        engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
      }),
    );
    writeFileSync(join(source, "extension.ts"), "export default {};");
    const project = await app.deps.projectService.create({ name: "Storage scopes" });
    const { instance, installedSource } = await app.deps.extensionService.enableInstalledSourceForProject({
      projectId: project.id,
      sourcePath: source,
      extensionId: "test.scope",
      name: "scope",
      installName: "scope",
      displayName: "Scope",
      manifest: { name: "scope" },
    });
    await check((signal) =>
      createStorageApi(app.deps, {
        signal,
        extensionInstanceId: instance.id,
        extensionId: installedSource.extension_id,
        projectId: project.id,
      }),
    );
  } finally {
    await app.close();
    rmSync(root, { recursive: true, force: true });
  }
};

test("runtime storage returns to project scope with the same durable migration version", () =>
  withStorage(async (create) => {
    const storage = create();
    await storage.set("value", "project");
    const resource = storage.scope({ type: "resource", resource: { type: "note", id: "one" } });
    await resource.set("value", "resource");
    expect(await resource.scope({ type: "project" }).get<string>("value")).toBe("project");
    await storage.migrate(1, async (previous) => {
      expect(previous).toBe(0);
    });
    await resource.migrate(1, async (previous) => {
      expect(previous).toBe(0);
    });
    await resource.scope({ type: "project" }).migrate(1, async () => {
      throw new Error("Wrong scope");
    });
    await storage.migrate(Number.MAX_SAFE_INTEGER, async (previous) => {
      expect(previous).toBe(1);
    });
    await storage.migrate(Number.MAX_SAFE_INTEGER, async () => {
      throw new Error("Version did not round trip");
    });
  }));

test("a retired migration stops before the first page and retries the same version from its saved marker", () =>
  withStorage(async (create) => {
    const controller = new AbortController();
    const storage = create(controller.signal);
    const tickets = storage.collection<{ title: string }>("tickets");
    await tickets.put("a", { title: "A" });
    // The marker is saved before the first page.
    storage.observe(() => controller.abort(new Error("retired")));
    await expectRejection(
      storage.migrate(1, async (_, migration) => {
        await migration.moveCollection("tickets", { keyPrefix: "ticket:" });
      }),
    ).toThrow("retired");
    let remaining: { moved: number } | undefined;
    await create().migrate(1, async (previous, migration) => {
      expect(previous).toBe(0);
      remaining = await migration.moveCollection("tickets", { keyPrefix: "ticket:" });
    });
    expect(remaining).toEqual({ moved: 1 });
  }));
