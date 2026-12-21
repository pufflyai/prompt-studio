import { expect, test } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describeProjectApp } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { adoptWorkspacesTool } from "./adopt-workspaces-tool";
import { needsBuiltInGitRecovery } from "./built-in-git-workspaces";
import { syncInstalledExtensionsForProject } from "./installed-extension-sync";
import { openPublishedCatalog } from "./publication/catalog";
import { packExtension } from "./publication/package";

describeProjectApp("Built-in Git recovery", (setup) => {
  let handle: EndpointApp;
  let sourcePath: string;
  setup(async (app, root) => {
    handle = app;
    sourcePath = join(root, "home", "extensions", "workspaces");
    await mkdir(sourcePath, { recursive: true });
    const manifest = {
      name: "workspaces",
      publisher: "pstdio",
      version: "0.1.0",
      main: "./extension.ts",
      engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
    };
    await writeFile(join(sourcePath, "package.json"), JSON.stringify(manifest));
    await writeFile(
      join(sourcePath, "extension.ts"),
      'export default { workspaceTypes: [{ id: "git", ref: { kind: "workspace-type", id: "git" }, label: "Git worktree", create() { throw new Error("unused"); }, resolve() { throw new Error("unused"); } }] };',
    );
    await handle.deps.extensionService.registerInstalledSource({
      installName: "workspaces",
      name: "workspaces",
      displayName: "Workspaces",
      extensionId: "pstdio.workspaces",
      manifest,
      sourcePath,
      sourceKind: "local_path",
      sourceHash: null,
    });
  });
  const legacyProject = async () => {
    const project = await handle.deps.projectService.create({ name: "Built-in era" });
    const workspace = await handle.deps.workspaceService.create({
      project_id: project.id,
      shorthand_base: "OLD",
      provider_id: "pstdio.worktree",
      branch: "kept-branch",
      provider_state: "provider_missing",
    });
    const reference = { version: 1 as const, data: { old: "reference" } };
    await handle.deps.workspaceService.updateProviderProjection(workspace.id, { provider_ref_json: reference });
    workspace.provider_ref_json = reference;
    return { project, workspace };
  };
  const copies = (id: string) => handle.deps.extensionService.listProjectExtensionInstances(id);

  test("built-in Git checkouts recover a provider without a preceding extension instance or row rewrite", async () => {
    const { project, workspace } = await legacyProject();
    expect(await copies(project.id)).toEqual([]);
    await syncInstalledExtensionsForProject({
      extensionApiMode: handle.deps.extensionApiMode,
      extensionService: handle.deps.extensionService,
      projectId: project.id,
    });
    const discovered = await copies(project.id);
    expect(discovered).toMatchObject([{ instance: { enabled: false } }]);
    expect(await handle.deps.extensionService.hasDefaultSourceChoice(project.id, "pstdio.workspaces")).toBe(false);
    expect(await needsBuiltInGitRecovery(handle.deps, project.id, discovered)).toBe(true);
    await adoptWorkspacesTool(handle.deps, project.id);
    expect(await copies(project.id)).toMatchObject([
      { instance: { enabled: true }, installedSource: { extension_id: "pstdio.workspaces" } },
    ]);
    expect(
      (await handle.deps.extensionRuntimeCatalog.get(project.id)).runtime.workspaceTypes.map(({ id }) => id),
    ).toContain("pstdio.workspaces.workspace-type.git");
    expect(await handle.deps.workspaceService.get(workspace.id)).toMatchObject({
      id: workspace.id,
      branch: workspace.branch,
      root_path: workspace.root_path,
      provider_ref_json: workspace.provider_ref_json,
    });
  });

  test("a disabled or removed local Workspaces choice is not re-added by built-in recovery", async () => {
    const { project } = await legacyProject();
    await adoptWorkspacesTool(handle.deps, project.id);
    const [{ instance }] = await copies(project.id);
    await handle.deps.extensionService.setProjectExtensionEnabled(instance!.id, false);
    await adoptWorkspacesTool(handle.deps, project.id);
    expect((await copies(project.id))[0]!.instance.enabled).toBe(false);
    await handle.deps.extensionService.removeProjectExtensionInstance(instance!.id);
    await adoptWorkspacesTool(handle.deps, project.id);
    expect((await copies(project.id)).every(({ instance }) => !instance.enabled)).toBe(true);
  });

  test("shared disabled and removed choices prevent adopting a new local default", async () => {
    const { project } = await legacyProject();
    const catalog = await openPublishedCatalog(handle.deps, project.id);
    const asset = await catalog.assets.stage({
      operationId: crypto.randomUUID(),
      source: await packExtension(sourcePath),
    });
    const choice = { extensionId: "pstdio.workspaces", revision: asset.sha256, version: "0.1.0", enabled: false };
    const expectedRevision = (await catalog.read(choice.extensionId)).revision;
    if (catalog.storage === "records") await catalog.select(choice, asset, { expectedRevision });
    else await catalog.select(choice, asset, expectedRevision);
    expect(await needsBuiltInGitRecovery(handle.deps, project.id, [])).toBe(false);
    await adoptWorkspacesTool(handle.deps, project.id);
    expect((await copies(project.id)).every(({ instance }) => !instance.enabled)).toBe(true);
    if (catalog.storage === "records") await catalog.remove("pstdio.workspaces");
    else
      await catalog.change("pstdio.workspaces", undefined, ({ records }) =>
        records.commit({ operationId: crypto.randomUUID(), edits: [{ recordId: "pstdio.workspaces", deleted: true }] }),
      );
    expect(await needsBuiltInGitRecovery(handle.deps, project.id, [])).toBe(false);
    await adoptWorkspacesTool(handle.deps, project.id);
    expect((await copies(project.id)).every(({ instance }) => !instance.enabled)).toBe(true);
  });
});
