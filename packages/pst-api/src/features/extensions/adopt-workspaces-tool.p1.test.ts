import { afterAll, beforeAll, expect } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createAssetBytesStorage } from "pst-storage";
import { testWithProjectFixture } from "../../test-utils/test-project-home";
import { adoptWorkspacesTool, combinedWorkspacesSource } from "./adopt-workspaces-tool";
import { installDefaultExtensions, registerInstalledExtensionSources } from "./default-extensions";
import { hashExtensionSourceAsync } from "./extension-runtime";
import { syncInstalledExtensionsForProject } from "./installed-extension-sync";
import { openPublishedCatalog, publishExtension, publishedOwner } from "./publication/catalog";
import { listPublishedChoices, readPublishedChoice } from "./publication/catalog-access";

// Worker shutdown can block on the shared log file lock.
let previousTargets: string | undefined;
beforeAll(() => {
  previousTargets = process.env.PSTDIO_LOG_TARGETS;
  process.env.PSTDIO_LOG_TARGETS = "stdout";
});
afterAll(() => {
  if (previousTargets === undefined) delete process.env.PSTDIO_LOG_TARGETS;
  else process.env.PSTDIO_LOG_TARGETS = previousTargets;
});

const testAdoption = testWithProjectFixture((handle, root, storageRoot) => {
  const source = (name: string, installName = name) => writeSource(name, join(root, "home", "extensions", installName));

  const writeSource = async (name: string, path: string) => {
    await mkdir(path, { recursive: true });
    const manifest = {
      name,
      publisher: "pstdio",
      version: "0.1.0",
      main: "./extension.ts",
      engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
    };
    await writeFile(join(path, "package.json"), JSON.stringify(manifest));
    await writeFile(
      join(path, "extension.ts"),
      'export default { workspaceTypes: [{ id: "git", ref: { kind: "workspace-type", id: "git" }, label: "Git worktree", create() { throw new Error("unused"); }, resolve() { throw new Error("unused"); } }] };',
    );
    return { path, manifest };
  };

  const enableSource = async (projectId: string, installName: string, item: Awaited<ReturnType<typeof source>>) =>
    handle.deps.extensionService.enableInstalledSourceForProject({
      projectId,
      installName,
      name: item.manifest.name,
      displayName: installName,
      extensionId: `pstdio.${item.manifest.name}`,
      manifest: item.manifest,
      sourcePath: item.path,
      sourceHash: null,
      sourceKind: "local_path",
      sourceRef: null,
      version: "0.1.0",
    });

  return { handle, root, storageRoot, source, writeSource, enableSource };
});

testAdoption(
  "consolidation preserves a team-required Git Workspaces tool until the owner releases its policy",
  async ({ handle, source, enableSource }) => {
    const project = await handle.deps.projectService.create({ name: "Managed predecessor" });
    const legacy = await source("git-workspaces");
    const combined = await source("workspaces");
    const old = await enableSource(project.id, "git-workspaces", legacy);
    const successor = await enableSource(project.id, "workspaces", combined);
    await handle.deps.extensionService.setProjectExtensionEnabled(successor.instance.id, false);
    const catalog = await openPublishedCatalog(handle.deps, project.id);
    expect((await readPublishedChoice(catalog, "pstdio.git-workspaces")).publication).toBeNull();
    let required = true;
    const deps = {
      ...handle.deps,
      accountService: {
        ...handle.deps.accountService,
        isExtensionManaged: async (projectId: string, extensionId: string) =>
          required && projectId === project.id && extensionId === "pstdio.git-workspaces",
      },
    };
    await adoptWorkspacesTool(deps, project.id);
    expect(
      (await deps.extensionService.getProjectExtensionInstance(project.id, old.instance.id))?.instance.enabled,
    ).toBe(true);
    expect(
      (await deps.extensionService.getProjectExtensionInstance(project.id, successor.instance.id))?.instance.enabled,
    ).toBe(false);
    required = false;
    await adoptWorkspacesTool(deps, project.id);
    expect(await deps.extensionService.getProjectExtensionInstance(project.id, old.instance.id)).toBeNull();
    expect(
      (await deps.extensionService.getProjectExtensionInstance(project.id, successor.instance.id))?.instance.enabled,
    ).toBe(true);
  },
);

testAdoption(
  "enabled Git Workspaces becomes one enabled, shared Workspaces tool and retains its source files",
  async ({ handle, source, enableSource }) => {
    const project = await handle.deps.projectService.create({ name: "Migration" });
    const legacy = await source("git-workspaces");
    const combined = await source("workspaces");
    const old = await enableSource(project.id, "git-workspaces", legacy);
    const replacement = await enableSource(project.id, "workspaces", combined);
    await handle.deps.extensionService.setProjectExtensionEnabled(replacement.instance.id, false);
    const catalog = await openPublishedCatalog(handle.deps, project.id);
    await publishExtension(handle.deps, {
      projectId: project.id,
      instanceId: old.instance.id,
      expectedRevision: (await readPublishedChoice(catalog, "pstdio.git-workspaces")).revision,
    });
    await adoptWorkspacesTool(handle.deps, project.id, [
      { path: combined.path, hash: await hashExtensionSourceAsync(combined.path) },
    ]);
    expect(
      (await listPublishedChoices(catalog)).map(({ extensionId, publication }) => ({
        id: extensionId,
        enabled: publication?.enabled,
      })),
    ).toEqual([{ id: "pstdio.workspaces", enabled: true }]);
    expect(
      (await handle.deps.extensionService.listProjectExtensionInstances(project.id)).map(
        ({ instance, installedSource }) => ({ id: installedSource.extension_id, enabled: instance.enabled }),
      ),
    ).toEqual([{ id: "pstdio.workspaces", enabled: true }]);
    expect(existsSync(join(legacy.path, "extension.ts"))).toBe(true);
    await syncInstalledExtensionsForProject({
      extensionApiMode: handle.deps.extensionApiMode,
      extensionService: handle.deps.extensionService,
      projectId: project.id,
    });
    expect(
      (await handle.deps.extensionService.listProjectExtensionInstances(project.id)).map(
        ({ installedSource }) => installedSource.extension_id,
      ),
    ).toEqual(["pstdio.workspaces"]);
    expect(await readFile(join(legacy.path, "package.json"), "utf8")).toContain("git-workspaces");
  },
);

testAdoption(
  "consolidation preserves the selected private Workspaces copy and does not publish its private files",
  async ({ handle, source, enableSource }) => {
    const project = await handle.deps.projectService.create({ name: "Private workspace tool" });
    const legacy = await source("git-workspaces");
    const combined = await source("workspaces");
    const privateCopy = await source("workspaces", "private-workspaces");
    await writeFile(join(privateCopy.path, "private-marker.txt"), "Keep this copy private");
    const old = await enableSource(project.id, "git-workspaces", legacy);
    const global = await enableSource(project.id, "workspaces", combined);
    const selected = await enableSource(project.id, "private-workspaces", privateCopy);
    const catalog = await openPublishedCatalog(handle.deps, project.id);
    await publishExtension(handle.deps, {
      projectId: project.id,
      instanceId: old.instance.id,
      expectedRevision: (await readPublishedChoice(catalog, "pstdio.git-workspaces")).revision,
    });
    await adoptWorkspacesTool(handle.deps, project.id, [
      { path: combined.path, hash: await hashExtensionSourceAsync(combined.path) },
    ]);
    const instances = await handle.deps.extensionService.listProjectExtensionInstances(project.id);
    expect(instances.find(({ instance }) => instance.enabled)?.instance.id).toBe(selected.instance.id);
    expect(instances.find(({ instance }) => instance.id === global.instance.id)?.instance.enabled).toBe(false);
    const shared = await readPublishedChoice(catalog, "pstdio.workspaces");
    expect(shared.publication).toMatchObject({ enabled: true });
    const bytes = await new Response(await catalog.assets.read(shared.asset!)).text();
    expect(bytes).not.toContain("private-marker.txt");
    expect((await readPublishedChoice(catalog, "pstdio.git-workspaces")).publication).toBeNull();
    expect(await readFile(join(privateCopy.path, "private-marker.txt"), "utf8")).toBe("Keep this copy private");
  },
);

testAdoption(
  "an in-place private Workspaces edit never becomes a new shared package",
  async ({ handle, source, enableSource }) => {
    const project = await handle.deps.projectService.create({ name: "Edited default" });
    const legacy = await source("git-workspaces");
    const combined = await source("workspaces");
    const old = await enableSource(project.id, "git-workspaces", legacy);
    await enableSource(project.id, "workspaces", combined);
    const catalog = await openPublishedCatalog(handle.deps, project.id);
    await publishExtension(handle.deps, {
      projectId: project.id,
      instanceId: old.instance.id,
      expectedRevision: (await readPublishedChoice(catalog, "pstdio.git-workspaces")).revision,
    });
    const accepted = { path: combined.path, hash: await hashExtensionSourceAsync(combined.path) };
    await writeFile(join(combined.path, "private-marker.txt"), "Private edit");
    await adoptWorkspacesTool(handle.deps, project.id, [accepted]);
    expect((await readPublishedChoice(catalog, "pstdio.workspaces")).publication).toBeNull();
    expect((await readPublishedChoice(catalog, "pstdio.git-workspaces")).publication).not.toBeNull();
    expect(await handle.deps.extensionService.getProjectExtensionInstance(project.id, old.instance.id)).not.toBeNull();
    expect(await readFile(join(combined.path, "private-marker.txt"), "utf8")).toBe("Private edit");
  },
);

testAdoption(
  "an unchanged older Workspaces installation upgrades before the shared Git provider is retired",
  async ({ handle, root, writeSource, enableSource }) => {
    const project = await handle.deps.projectService.create({ name: "Old workspace browser" });
    // Run the upgrade in its own install root. A live scan of the old folders can otherwise
    // re-register the retired provider after adoption removes it.
    const home = join(root, "upgrade");
    const legacy = await writeSource("git-workspaces", join(home, "extensions", "git-workspaces"));
    const oldBrowser = await writeSource("workspaces", join(home, "extensions", "workspaces"));
    await writeFile(join(oldBrowser.path, "extension.ts"), "export default {};\n");
    const old = await enableSource(project.id, "git-workspaces", legacy);
    const browser = await enableSource(project.id, "workspaces", oldBrowser);
    const catalog = await openPublishedCatalog(handle.deps, project.id);
    for (const [id, instanceId] of [
      ["pstdio.git-workspaces", old.instance.id],
      ["pstdio.workspaces", browser.instance.id],
    ])
      await publishExtension(handle.deps, {
        projectId: project.id,
        instanceId: instanceId!,
        expectedRevision: (await readPublishedChoice(catalog, id!)).revision,
      });
    const combined = await writeSource("workspaces", join(root, "next-workspaces"));
    const installed = await installDefaultExtensions({
      env: { PSTDIO_HOME: home },
      extensionApiMode: handle.deps.extensionApiMode,
      config: {
        defaultExtensions: [{ source: combined.path, installName: "workspaces", skipInstall: true, force: true }],
      },
      registerInstalledSources: (items) => registerInstalledExtensionSources(handle.deps.extensionService, items),
    });
    expect(installed.map(({ targetPath }) => targetPath)).toEqual([oldBrowser.path]);
    expect(await combinedWorkspacesSource(oldBrowser.path, handle.deps.extensionApiMode)).toBe(true);
    await adoptWorkspacesTool(
      handle.deps,
      project.id,
      installed.map(({ targetPath, sourceHash }) => ({ path: targetPath, hash: sourceHash })),
    );
    expect((await readPublishedChoice(catalog, "pstdio.git-workspaces")).publication).toBeNull();
    expect((await readPublishedChoice(catalog, "pstdio.workspaces")).publication).toMatchObject({ enabled: true });
    expect(await handle.deps.extensionService.getProjectExtensionInstance(project.id, old.instance.id)).toBeNull();
  },
);

testAdoption(
  "an unavailable shared successor keeps the legacy fallback and private files until its package can be verified",
  async ({ handle, storageRoot, source, enableSource }) => {
    const project = await handle.deps.projectService.create({ name: "Unavailable shared tool" });
    const legacy = await source("git-workspaces");
    const combined = await source("workspaces");
    const old = await enableSource(project.id, "git-workspaces", legacy);
    const next = await enableSource(project.id, "workspaces", combined);
    const catalog = await openPublishedCatalog(handle.deps, project.id);
    for (const [id, instanceId] of [
      ["pstdio.git-workspaces", old.instance.id],
      ["pstdio.workspaces", next.instance.id],
    ])
      await publishExtension(handle.deps, {
        projectId: project.id,
        instanceId: instanceId!,
        expectedRevision: (await readPublishedChoice(catalog, id!)).revision,
      });
    const shared = await readPublishedChoice(catalog, "pstdio.workspaces");
    await writeFile(join(combined.path, "private-marker.txt"), "Keep private");
    const asset = shared.asset!;
    const sourceBytes = await new Response(await catalog.assets.read(asset)).arrayBuffer();
    const owner = publishedOwner(project.id, handle.deps.extensionApiMode);
    const bytes = createAssetBytesStorage(storageRoot);
    await bytes.removeVersion(owner, asset);
    expect(await adoptWorkspacesTool(handle.deps, project.id)).toBeUndefined();
    expect((await readPublishedChoice(catalog, "pstdio.git-workspaces")).publication).not.toBeNull();
    expect(await handle.deps.extensionService.getProjectExtensionInstance(project.id, old.instance.id)).not.toBeNull();
    const restored = await catalog.assets.stage({
      operationId: crypto.randomUUID(),
      source: new Blob([sourceBytes], { type: asset.mediaType }),
    });
    expect(restored).toEqual(asset);
    await adoptWorkspacesTool(handle.deps, project.id);
    expect((await readPublishedChoice(catalog, "pstdio.git-workspaces")).publication).toBeNull();
    expect((await readPublishedChoice(catalog, "pstdio.workspaces")).asset).toEqual(shared.asset);
    expect(await readFile(join(combined.path, "private-marker.txt"), "utf8")).toBe("Keep private");
  },
);

testAdoption(
  "a different publisher named workspaces cannot shadow the first-party successor",
  async ({ handle, root, source, enableSource }) => {
    const project = await handle.deps.projectService.create({ name: "Qualified successor" });
    const combined = await source("workspaces");
    const privatePath = join(root, "repo", "workspaces");
    await mkdir(privatePath, { recursive: true });
    const manifest = { ...combined.manifest, publisher: "acme" };
    await writeFile(join(privatePath, "package.json"), JSON.stringify(manifest));
    await writeFile(join(privatePath, "extension.ts"), await readFile(join(combined.path, "extension.ts")));
    await writeFile(join(privatePath, "private.txt"), "Acme customization");
    const acme = await handle.deps.extensionService.enableInstalledSourceForProject({
      projectId: project.id,
      installName: "workspaces",
      name: "workspaces",
      displayName: "Acme Workspaces",
      extensionId: "acme.workspaces",
      manifest,
      sourcePath: privatePath,
      sourceKind: "local_path",
      sourceHash: null,
      sourceRef: null,
      version: "0.1.0",
    });
    const legacy = await source("git-workspaces");
    const old = await enableSource(project.id, "git-workspaces", legacy);
    const successor = await enableSource(project.id, "workspaces", combined);
    await handle.deps.extensionService.setProjectExtensionEnabled(successor.instance.id, false);
    const catalog = await openPublishedCatalog(handle.deps, project.id);
    await publishExtension(handle.deps, {
      projectId: project.id,
      instanceId: old.instance.id,
      expectedRevision: (await readPublishedChoice(catalog, "pstdio.git-workspaces")).revision,
    });
    await adoptWorkspacesTool(handle.deps, project.id, [
      { path: combined.path, hash: await hashExtensionSourceAsync(combined.path) },
    ]);
    expect((await readPublishedChoice(catalog, "pstdio.git-workspaces")).publication).toBeNull();
    expect((await readPublishedChoice(catalog, "pstdio.workspaces")).publication).toMatchObject({ enabled: true });
    expect(
      (await handle.deps.extensionService.getProjectExtensionInstance(project.id, acme.instance.id))?.instance.enabled,
    ).toBe(true);
    expect(await readFile(join(privatePath, "private.txt"), "utf8")).toBe("Acme customization");
  },
);
