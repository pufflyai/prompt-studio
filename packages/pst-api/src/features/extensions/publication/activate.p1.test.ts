import { expect } from "bun:test";
import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createPublishedToolActivation } from "../../../services/relay/published-tool-activation";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { testWithProjectFixture } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { legacyStorage } from "../../legacy-storage";
import { syncRepoExtensionsForProject } from "../repo-extensions";
import { createTestExtensionSource } from "../test-utils/create-test-extension-source";
import { activatePublishedSet } from "./activate";
import { openPublishedCatalog } from "./catalog";
import { packExtension } from "./package";

const testActivation = testWithProjectFixture((app, root) => {
  const stage = async (projectId: string, source: string) => {
    const catalog = await openPublishedCatalog(app.deps, projectId);
    const asset = await catalog.assets.stage({ operationId: crypto.randomUUID(), source: await packExtension(source) });
    await catalog.select(
      { extensionId: "test.unrelated", revision: asset.sha256, version: "0.0.0", enabled: true },
      asset,
    );
    return {
      asset,
      publication: {
        extensionId: "test.unrelated",
        revision: asset.sha256,
        version: "0.0.0",
        enabled: true,
      },
    };
  };
  const installed = async (projectId: string) =>
    (await app.deps.extensionService.listProjectExtensionInstances(projectId))[0];

  return { app, root, stage, installed };
});

type Entry = Parameters<typeof activatePublishedSet>[2][number];
const activatePublication = async (
  deps: EndpointApp["deps"],
  projectId: string,
  publication: Entry["publication"],
  asset: Entry["asset"],
  signal?: AbortSignal,
  adopt = false,
) => (await activatePublishedSet(deps, projectId, [{ publication, asset }], signal, adopt))[0];

const savedData = async (app: EndpointApp, projectId: string, instance: string) => {
  const value = { keep: true };
  if (app.deps.extensionApiMode.storage === "records") {
    const owner = { projectId, ownerId: "test.unrelated" };
    const records = app.deps.recordsService!;
    await app.deps.extensionRuntimeCatalog.ensureReady(projectId);
    await records
      .forOwner(owner)
      .commit({ operationId: "save", edits: [{ kind: "state", id: "saved", replace: value }] });
    return async (_instanceId: string) => (await records.forOwner(owner).get("saved"))?.value;
  }
  const storage = legacyStorage(app.deps);
  const scope = (id: string) => ({ extension_instance_id: id, scope_type: "project", scope_id: projectId });
  await storage.setKv({ ...scope(instance), key: "saved", value_json: value });
  return async (id: string) => (await storage.getKv(scope(id), "saved"))?.value_json;
};
const stateSource = (app: EndpointApp, updated = false) => {
  const storage = app.deps.extensionApiMode.storage === "records" ? { storage: { kinds: { state: {} } } } : {};
  return `export default ${JSON.stringify(updated ? { ...storage, commands: [] } : storage)};\n`;
};

testActivation(
  "verified revisions retain extension data and share enable choices; failed activation keeps the usable package",
  async ({ app, root, stage, installed }) => {
    const project = await app.deps.projectService.create({ name: "Receiver" });
    const source = createTestExtensionSource({
      extensionApiMode: app.deps.extensionApiMode,
      root,
      installName: "unrelated",
      name: "unrelated",
      displayName: "Unrelated",
    });
    await writeFile(join(source, "extension.ts"), stateSource(app));
    await writeFile(join(source, "payload.bin"), new Uint8Array([0, 255, 17]));
    const first = await stage(project.id, source);
    expect(await activatePublication(app.deps, project.id, first.publication, first.asset)).toBe("active");
    const previous = await installed(project.id);
    expect(await readFile(join(previous.installedSource.source_path, "payload.bin"))).toEqual(
      Buffer.from([0, 255, 17]),
    );
    const readSaved = await savedData(app, project.id, previous.instance.id);
    await app.deps.extensionService.setProjectExtensionEnabled(previous.instance.id, false);
    await writeFile(join(source, "extension.ts"), "throw new Error('invalid publication'); export default {};");
    const broken = await stage(project.id, source);
    await expectRejection(
      activatePublication(app.deps, project.id, { ...broken.publication, enabled: true }, broken.asset),
    ).toThrow();
    expect((await installed(project.id)).instance.enabled).toBe(false);
    expect((await installed(project.id)).installedSource.source_path).toBe(previous.installedSource.source_path);
    expect(await readFile(join(previous.installedSource.source_path, "extension.ts"), "utf8")).toContain(
      stateSource(app),
    );
    const absent = { ...first.asset, sha256: "f".repeat(64) };
    await expectRejection(
      activatePublication(app.deps, project.id, { ...first.publication, revision: absent.sha256 }, absent),
    ).toThrow();
    expect((await installed(project.id)).installedSource.source_path).toBe(previous.installedSource.source_path);
    await writeFile(join(source, "extension.ts"), stateSource(app, true));
    const next = await stage(project.id, source);
    await activatePublication(app.deps, project.id, next.publication, next.asset);
    const updated = await installed(project.id);
    expect(updated.instance.id).not.toBe(previous.instance.id);
    // The replaced revision's folder is removed with its source row.
    expect(existsSync(previous.installedSource.source_path)).toBe(false);
    expect(updated.instance.enabled).toBe(true);
    expect(updated.installedSource.loaded_revision).toBe(next.asset.sha256);
    expect(await readSaved(updated.instance.id)).toEqual({ keep: true });
    await activatePublication(app.deps, project.id, first.publication, first.asset);
    const restored = await installed(project.id);
    expect(restored.installedSource.loaded_revision).toBe(first.asset.sha256);
    expect(await readSaved(restored.instance.id)).toEqual({ keep: true });
  },
);

testActivation(
  "unpublished edits remain private overrides until explicit adoption",
  async ({ app, root, stage, installed }) => {
    const project = await app.deps.projectService.create({ name: "Override" });
    const source = createTestExtensionSource({
      extensionApiMode: app.deps.extensionApiMode,
      root,
      installName: "override",
      name: "unrelated",
      displayName: "Unrelated",
    });
    const first = await stage(project.id, source);
    await activatePublication(app.deps, project.id, first.publication, first.asset);
    const previous = await installed(project.id);
    await writeFile(join(previous.installedSource.source_path, "local.txt"), "private draft");
    await app.deps.extensionService.reloadInstalledSourceBySourcePath(previous.installedSource.source_path);
    await writeFile(join(source, "new.txt"), "published update");
    const next = await stage(project.id, source);
    expect(await activatePublication(app.deps, project.id, next.publication, next.asset)).toBe("local-override");
    expect((await installed(project.id)).installedSource.source_path).toBe(previous.installedSource.source_path);
    await activatePublication(app.deps, project.id, next.publication, next.asset, undefined, true);
    expect((await installed(project.id)).installedSource.loaded_revision).toBe(next.asset.sha256);
    expect(await readFile(join(previous.installedSource.source_path, "local.txt"), "utf8")).toBe("private draft");
  },
);

testActivation("the enabled state follows the published selection", async ({ app, root, stage, installed }) => {
  const project = await app.deps.projectService.create({ name: "Automation" });
  const source = createTestExtensionSource({
    extensionApiMode: app.deps.extensionApiMode,
    root,
    installName: "automation",
    name: "unrelated",
    displayName: "Unrelated",
  });
  const first = await stage(project.id, source);
  await activatePublication(app.deps, project.id, { ...first.publication, enabled: false }, first.asset);
  const previous = await installed(project.id);
  expect(previous.instance.enabled).toBe(false);
  await activatePublication(app.deps, project.id, { ...first.publication, enabled: true }, first.asset);
  expect((await installed(project.id)).instance.enabled).toBe(true);
});

testActivation("concurrent catch-up installs one instance for an extension", async ({ app, root, stage }) => {
  const project = await app.deps.projectService.create({ name: "Concurrent receiver" });
  const source = createTestExtensionSource({
    extensionApiMode: app.deps.extensionApiMode,
    root,
    installName: "concurrent",
    name: "unrelated",
    displayName: "Unrelated",
  });
  const first = await stage(project.id, source);
  await Promise.all([
    activatePublication(app.deps, project.id, first.publication, first.asset),
    activatePublication(app.deps, project.id, first.publication, first.asset),
  ]);
  expect(await app.deps.extensionService.listProjectExtensionInstances(project.id)).toHaveLength(1);
});

testActivation(
  "editing the active source during preparation preserves the new local override",
  async ({ app, root, stage, installed }) => {
    const project = await app.deps.projectService.create({ name: "Concurrent edit" });
    const source = createTestExtensionSource({
      extensionApiMode: app.deps.extensionApiMode,
      root,
      installName: "edit",
      name: "unrelated",
      displayName: "Unrelated",
    });
    const first = await stage(project.id, source);
    await activatePublication(app.deps, project.id, first.publication, first.asset);
    const previous = await installed(project.id);
    const draft = join(previous.installedSource.source_path, "draft.txt");
    await writeFile(
      join(source, "extension.ts"),
      `await Bun.write(${JSON.stringify(draft)}, "private draft"); export default {};`,
    );
    const next = await stage(project.id, source);
    await expectRejection(activatePublication(app.deps, project.id, next.publication, next.asset)).toThrow(
      "Local override changed",
    );
    expect(await activatePublication(app.deps, project.id, next.publication, next.asset)).toBe("local-override");
    expect((await installed(project.id)).installedSource.source_path).toBe(previous.installedSource.source_path);
    expect(await readFile(draft, "utf8")).toBe("private draft");
  },
);

testActivation(
  "a shared disable reaches a private override without executing an incompatible published package",
  async ({ app, root, stage, installed }) => {
    const project = await app.deps.projectService.create({ name: "Private automation" });
    const source = createTestExtensionSource({
      extensionApiMode: app.deps.extensionApiMode,
      root,
      installName: "private-automation",
      name: "unrelated",
      displayName: "Unrelated",
    });
    const first = await stage(project.id, source);
    await activatePublication(app.deps, project.id, { ...first.publication }, first.asset);
    const previous = await installed(project.id);
    await writeFile(join(previous.installedSource.source_path, "draft.txt"), "private override");
    await writeFile(
      join(source, "extension.ts"),
      'throw new Error("must not evaluate remote implementation"); export default {};',
    );
    const next = await stage(project.id, source);
    expect(await activatePublication(app.deps, project.id, { ...next.publication, enabled: false }, next.asset)).toBe(
      "local-override",
    );
    expect((await installed(project.id)).instance.enabled).toBe(false);
    expect((await installed(project.id)).installedSource.source_path).toBe(previous.installedSource.source_path);
  },
);

testActivation(
  "catch-up reapplies an unchanged shared disable to a local override",
  async ({ app, root, stage, installed }) => {
    const project = await app.deps.projectService.create({ name: "Disabled override" });
    const source = createTestExtensionSource({
      extensionApiMode: app.deps.extensionApiMode,
      root,
      installName: "local-copy",
      name: "unrelated",
      displayName: "Local copy",
    });
    const { asset, publication } = await stage(project.id, source);
    const catalog = await openPublishedCatalog(app.deps, project.id);
    await catalog.select({ ...publication, enabled: false }, asset);
    const activation = createPublishedToolActivation({
      deps: app.deps,
      projectId: project.id,
      signal: new AbortController().signal,
      requiredOwners: () => {},
    });
    activation.select("disabled");
    await activation.done();
    expect(activation.status()).toBeUndefined();
    const local = await installed(project.id);
    expect(local.instance.enabled).toBe(false);
    const draft = join(local.installedSource.source_path, "draft.txt");
    await writeFile(draft, "preserve");
    await app.deps.extensionService.setProjectExtensionEnabled(local.instance.id, true);
    expect((await installed(project.id)).instance.enabled).toBe(true);
    activation.retry();
    await activation.done();
    expect(activation.status()).toBeUndefined();
    expect((await installed(project.id)).instance.enabled).toBe(false);
    expect(await readFile(draft, "utf8")).toBe("preserve");
    const service = app.deps.extensionService;
    const apply = service.activatePublishedExtensions;
    let changed = false;
    service.activatePublishedExtensions = async (plans) => {
      const result = await apply(plans);
      if (!changed) {
        changed = true;
        await service.setProjectExtensionEnabled(local.instance.id, true);
        activation.retry();
      }
      return result;
    };
    try {
      activation.select("disabled");
      await activation.done();
      expect(changed).toBe(true);
      expect((await installed(project.id)).instance.enabled).toBe(false);
    } finally {
      service.activatePublishedExtensions = apply;
    }
  },
);

testActivation(
  "catch-up restores an evicted published cache and retains extension data",
  async ({ app, root, stage, installed }) => {
    const project = await app.deps.projectService.create({ name: "Evicted cache" });
    const source = createTestExtensionSource({
      extensionApiMode: app.deps.extensionApiMode,
      root,
      installName: "evicted",
      name: "unrelated",
      displayName: "Unrelated",
    });
    await writeFile(join(source, "extension.ts"), stateSource(app));
    await stage(project.id, source);
    const activation = createPublishedToolActivation({
      deps: app.deps,
      projectId: project.id,
      signal: new AbortController().signal,
      requiredOwners: () => {},
    });
    const catchUp = async () => {
      activation.select("same publication");
      await activation.done();
      expect(activation.status()).toBeUndefined();
    };
    await catchUp();
    const previous = await installed(project.id);
    const readSaved = await savedData(app, project.id, previous.instance.id);
    await rm(previous.installedSource.source_path, { recursive: true, force: true });
    await catchUp();
    const repaired = await installed(project.id);
    expect(repaired.instance.id).not.toBe(previous.instance.id);
    expect(await readSaved(repaired.instance.id)).toEqual({ keep: true });
    expect(await readFile(join(repaired.installedSource.source_path, "extension.ts"), "utf8")).toBe(stateSource(app));
  },
);

testActivation(
  "a failed member of a new set leaves every previous source active",
  async ({ app, root, stage, installed }) => {
    const project = await app.deps.projectService.create({ name: "Atomic set" });
    const firstPath = createTestExtensionSource({
      extensionApiMode: app.deps.extensionApiMode,
      root,
      installName: "atomic-first",
      name: "unrelated",
      displayName: "First",
    });
    const secondPath = createTestExtensionSource({
      extensionApiMode: app.deps.extensionApiMode,
      root,
      installName: "atomic-second",
      name: "second",
      displayName: "Second",
    });
    const first = await stage(project.id, firstPath);
    await activatePublication(app.deps, project.id, first.publication, first.asset);
    const previous = await installed(project.id);
    await writeFile(join(firstPath, "new.txt"), "new revision");
    const next = await stage(project.id, firstPath);
    await writeFile(join(secondPath, "extension.ts"), 'throw new Error("broken member"); export default {};');
    const badAsset = await (await openPublishedCatalog(app.deps, project.id)).assets.stage({
      operationId: crypto.randomUUID(),
      source: await packExtension(secondPath),
    });
    const { activatePublishedSet } = await import("./activate");
    await expectRejection(
      activatePublishedSet(app.deps, project.id, [
        { publication: next.publication, asset: next.asset },
        {
          publication: { ...next.publication, extensionId: "test.second", revision: badAsset.sha256 },
          asset: badAsset,
        },
      ]),
    ).toThrow();
    expect((await installed(project.id)).installedSource.id).toBe(previous.installedSource.id);
    expect(await app.deps.extensionService.listProjectExtensionInstances(project.id)).toHaveLength(1);
  },
);

testActivation(
  "a complete set rejects conflicting resource prefixes before switching any source",
  async ({ app, root }) => {
    const project = await app.deps.projectService.create({ name: "Set prefixes" });
    const entries = [];
    for (const name of ["prefix-first", "prefix-second"]) {
      const source = createTestExtensionSource({
        extensionApiMode: app.deps.extensionApiMode,
        root,
        installName: name,
        name,
        displayName: name,
      });
      await writeFile(
        join(source, "extension.ts"),
        'export default { resourceKinds: [{ id: "item", ref: { kind: "resource-kind", id: "item" }, prefix: "XX" }] };',
      );
      const asset = await (await openPublishedCatalog(app.deps, project.id)).assets.stage({
        operationId: crypto.randomUUID(),
        source: await packExtension(source),
      });
      entries.push({
        publication: {
          extensionId: `test.${name}`,
          revision: asset.sha256,
          version: "0.0.0",
          enabled: true,
        },
        asset,
      });
    }
    const { activatePublishedSet } = await import("./activate");
    await expectRejection(activatePublishedSet(app.deps, project.id, entries)).toThrow("prefix");
    expect(await app.deps.extensionService.listProjectExtensionInstances(project.id)).toHaveLength(0);
  },
);

testActivation(
  "delayed publication never turns a discovered disabled folder into a private override",
  async ({ app, root, stage, installed }) => {
    const { deps } = app;
    const { id } = await deps.projectService.create({ name: "Delayed activation" });
    const repoPath = join(root, "restored");
    const source = createTestExtensionSource({
      extensionApiMode: app.deps.extensionApiMode,
      root,
      installName: "published",
      name: "unrelated",
      displayName: "Published",
    });
    const copied = createTestExtensionSource({
      extensionApiMode: app.deps.extensionApiMode,
      root: join(repoPath, ".pstdio"),
      installName: "copied",
      name: "unrelated",
      displayName: "Restored",
    });
    const { publication, asset } = await stage(id, source);
    await syncRepoExtensionsForProject({
      extensionApiMode: app.deps.extensionApiMode,
      extensionService: deps.extensionService,
      installedExtensionSourcesService: deps.installedExtensionSourcesService,
      projectId: id,
      repoPath,
      enable: () => false,
    });
    expect((await installed(id)).instance.enabled).toBe(false);
    expect(await activatePublication(deps, id, publication, asset)).toBe("active");
    const active = await installed(id);
    expect(active.instance.enabled).toBe(true);
    expect(active.installedSource.loaded_revision).toBe(asset.sha256);
    expect(existsSync(copied)).toBe(true);
  },
);
