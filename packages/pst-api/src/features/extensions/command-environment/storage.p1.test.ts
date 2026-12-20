import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { createTestApp } from "../../../test-utils/create-test-app";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { ExtensionRuntimeGenerationStaleError } from "../project-extension-runtime-snapshot";
import { createStorageApi } from "./storage";

test("host storage exposes document groups, verified assets, legacy access, and isolated workbench scopes", async () => {
  const root = await mkdtemp(join(tmpdir(), "storage-context-"));
  const previousHome = process.env.PSTDIO_HOME;
  const previousDefaults = process.env.PSTDIO_DEFAULT_EXTENSIONS;
  process.env.PSTDIO_HOME = join(root, "home");
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  const handle = await createTestApp({ storageRoot: join(root, "storage") });
  try {
    const sourcePath = join(root, "example");
    await mkdir(sourcePath);
    await writeFile(
      join(sourcePath, "package.json"),
      JSON.stringify({
        name: "example",
        publisher: "example",
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
      }),
    );
    await writeFile(join(sourcePath, "extension.ts"), "export default {};");
    const context = async (name: string, signal?: AbortSignal) => {
      const project = await handle.deps.projectService.create({ name });
      const enabled = await handle.deps.extensionService.enableInstalledSourceForProject({
        projectId: project.id,
        displayName: "Example",
        extensionId: "example.example",
        installName: "example",
        name: "example",
        manifest: { id: "example.example" },
        sourceKind: "local_path",
        sourcePath,
      });
      return createStorageApi(handle.deps, {
        projectId: project.id,
        extensionInstanceId: enabled.instance.id,
        extensionId: enabled.installedSource.extension_id,
        signal,
      });
    };
    const [first, other] = await Promise.all([context("First"), context("Other")]);
    const controller = new AbortController();
    const recordId = first.records.id("observed");
    const hints: unknown[] = [];
    const observation = first.observe((change) => hints.push(change), {
      recordIds: [recordId],
      signal: controller.signal,
    });
    await other.set("observed", "other project");
    await first.set("different", "same project");
    expect(hints).toEqual([]);
    await first.set("observed", "committed locally while signed out");
    expect(hints).toEqual([{ recordIds: [recordId] }]);
    controller.abort();
    await first.set("observed", "after disposal");
    expect(hints).toHaveLength(1);
    observation.close();
    expect(await first.canMigrate()).toBe(true);
    const tickets = first.collection<{ title: string; position?: string }>("tickets");
    await tickets.put("a", { title: "Original" });
    const old = (await tickets.read("a"))!;
    await tickets.update("a", { title: "Received edit" });
    expect(await tickets.updateIfUnchanged("a", old.revision, { ...old.value, position: "position" })).toBe(false);
    const current = (await tickets.read("a"))!;
    expect(await tickets.updateIfUnchanged("a", current.revision, { ...current.value, position: "position" })).toBe(
      true,
    );
    expect(await tickets.get("a")).toEqual({ title: "Received edit", position: "position" });
    const beforeDelete = (await tickets.read("a"))!;
    await tickets.delete("a");
    await tickets.put("a", beforeDelete.value);
    expect(await tickets.updateIfUnchanged("a", beforeDelete.revision, { title: "Stale edit" })).toBe(false);
    expect(await other.collection("tickets").read("a")).toBeUndefined();
    expect(first.ids.create()).toMatch(/^[0-9a-f-]{14}7[0-9a-f-]{21}$/);
    expect(first.ids.create("nt")).toMatch(/^nt_[0-9A-Za-z]{22}$/);
    const firstPosition = first.positions.between();
    const nextPosition = first.positions.between(firstPosition);
    expect(firstPosition < nextPosition).toBe(true);
    const { environmentId } = await handle.deps.environmentService.get();
    expect(firstPosition).toContain(Buffer.from(environmentId).toString("hex"));
    await first.migrate(1, async (previous, migration) => {
      expect(previous).toBe(0);
      const id = migration.id("source");
      expect(migration.id("source")).toBe(id);
      expect(migration.id("source", "nt")).toMatch(/^nt_[0-9A-Za-z]{22}$/);
      await first.records.commit({ operationId: id, edits: [{ recordId: id, replace: { imported: true } }] });
      expect((await first.records.read(id)).value).toEqual({ imported: true });
      await other.migrate(1, async (_, otherMigration) => {
        expect(otherMigration.id("source")).not.toBe(id);
      });
    });
    await first.set("setting", "old API");
    const observed = await first.records.read(first.records.id("setting"));
    expect(observed.value).toBe("old API");
    const asset = await first.assets.stage({
      operationId: "asset",
      source: new Blob(["verified"], { type: "text/plain" }),
    });
    const group = {
      operationId: "save",
      edits: [
        { recordId: first.records.id("setting"), expectedRevision: observed.revision, replace: "new API", asset },
      ],
    };
    expect((await first.records.commit(group)).status).toBe("saved-locally");
    expect(await first.get<string>("setting")).toBe("new API");
    expect((await other.records.read(other.records.id("setting"))).exists).toBe(false);
    const missing = { ...asset, sha256: "0".repeat(64) };
    await expectRejection(
      first.records.commit({
        operationId: "incomplete",
        edits: [
          {
            recordId: first.records.id("partial"),
            expectedRevision: (await first.records.read(first.records.id("partial"))).revision,
            asset: missing,
          },
        ],
      }),
    ).toThrow();
    expect((await first.records.read(first.records.id("partial"))).exists).toBe(false);
    expect(
      (
        await first.records.commit({
          operationId: "open-caller",
          edits: [{ recordId: first.records.id("setting"), expectedRevision: observed.revision, replace: "retained" }],
        })
      ).state,
    ).toBe("refused");
    expect(await first.get<string>("setting")).toBe("new API");
    await first.set("setting", "retained");
    expect(await first.get<string>("setting")).toBe("retained");
    const scoped = first.scope({ type: "resource", resource: { type: "example.note", id: "note" } });
    await scoped.set("setting", "scoped");
    expect((await scoped.records.read(scoped.records.id("setting"))).value).toBe("scoped");
    const projectAgain = scoped.scope({ type: "project" });
    expect(projectAgain.records.id("setting")).toBe(first.records.id("setting"));
    expect((await projectAgain.records.read(projectAgain.records.id("setting"))).value).toBe("retained");
    const retirement = new AbortController();
    const retired = await context("Retired", retirement.signal);
    retirement.abort(new ExtensionRuntimeGenerationStaleError("retired"));
    await expectRejection(retired.set("setting", "after retirement")).toThrow("invalidated");
    await expectRejection(retired.collection("tickets").put("a", { title: "after retirement" })).toThrow("invalidated");
  } finally {
    await handle.close();
    if (previousHome === undefined) delete process.env.PSTDIO_HOME;
    else process.env.PSTDIO_HOME = previousHome;
    if (previousDefaults === undefined) delete process.env.PSTDIO_DEFAULT_EXTENSIONS;
    else process.env.PSTDIO_DEFAULT_EXTENSIONS = previousDefaults;
    await rm(root, { recursive: true, force: true });
  }
});
