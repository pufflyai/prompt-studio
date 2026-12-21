import { expect } from "bun:test";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { projectInfoState, writeProjectInfo } from "pst-sync/records";
import * as Y from "yjs";
import { publishedSelectionId } from "../../../services/core-records/published-extension-read";
import { publicationMapping } from "../../../services/legacy-import/publications";
import { legacyProjectInfo } from "../../../services/relay/legacy-project-info";
import { createPublishedToolActivation } from "../../../services/relay/published-tool-activation";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { testProjectHome } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { resolveLocalWorkspaceTarget } from "../../extensions/command-environment/workspace-target";
import { installDefaultExtensions, syncInstalledExtensionsForProject } from "../../extensions/default-extensions";
import { withProjectExtensionChoices } from "../../extensions/project-extension-choices";
import { openPublishedCatalog } from "../../extensions/publication/catalog";
import { inProjectWorkspaceQueue, provisionProjectWorkspaces } from "../../workspaces/provision-coordinator";
import { createRecoveredProject, ensureRecoveredWorkspace } from "../cloud-project-recovery";
import { retryProjectExtensions, setupProjectExtensions } from "../project-extension-setup";
import { initializeProjectWorkspace, pendingProjectTools, resumeRestoredFolderSetup } from "../project-folder";

let root: string;
let handle: EndpointApp;
const setupTest = (title: string, run: () => Promise<void>) =>
  testProjectHome(title, async ({ root: directory, open }) => {
    root = directory;
    handle = await open();
    try {
      // Startup reads the defaults before each case replaces them.
      await handle.startupSettled;
      await run();
    } finally {
      await handle.close();
    }
  });

const setupCases =
  <T>(values: T[]) =>
  (title: string, run: (value: T) => Promise<void>) => {
    for (const value of values) setupTest(title.replace("%s", String(value)), () => run(value));
  };

const fixtureId = "example.shared-fixture";
// Recovery must honor a disabled selection even before package bytes arrive.
// A legacy deletion becomes an explicit removal on the Records side.
const seedChoice = async (id: string, enabled: boolean, removal?: "deleted" | "removed") => {
  const { deps } = handle;
  const catalog = await openPublishedCatalog(deps, id);
  const selection = { revision: "a".repeat(64), enabled };
  const removed = { teamPolicyRevision: "policy-1", removed: true };
  if (catalog.storage === "legacy") {
    await catalog.records.commit({ operationId: "publish", edits: [{ recordId: fixtureId, replace: selection }] });
    if (removal)
      await catalog.records.commit({
        operationId: "remove",
        edits: [
          { recordId: fixtureId, ...(removal === "deleted" ? { deleted: true as const } : { replace: removed }) },
        ],
      });
    return;
  }
  const records = deps.recordsService!.forOwner({ projectId: id, ownerId: "core" });
  const mapping = publicationMapping(fixtureId);
  const commit = (operationId: string, replace: ReturnType<typeof mapping.value>) =>
    records.commit({
      operationId,
      edits: [{ id: publishedSelectionId(fixtureId), kind: "published-extension", replace }],
    });
  await commit("publish", mapping.value(selection, false));
  if (removal) await commit("remove", mapping.value(removed, removal === "deleted"));
};

const extension = async (name: string, broken = false) => {
  const source = join(root, name);
  await mkdir(source);
  await writeFile(
    join(source, "package.json"),
    JSON.stringify({
      name,
      publisher: "example",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
    }),
  );
  await writeFile(
    join(source, "extension.ts"),
    broken ? 'import "./missing-dependency.ts"; export default {};' : "export default {};",
  );
  return { source, installName: name, skipInstall: true };
};

setupTest("a removal learned after reconnect takes effect even when both selected sets are empty", async () => {
  const { deps } = handle;
  const { id } = await deps.projectService.create({ name: "Reconnected" });
  process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([await extension("shared-fixture")]);
  await setupProjectExtensions(deps, id, true);
  const enabled = async () =>
    (await deps.extensionService.listEnabledSourcesForProject(id)).some(
      ({ installedSource }) => installedSource.extension_id === "example.shared-fixture",
    );
  const catalog = await openPublishedCatalog(deps, id);
  const activation = createPublishedToolActivation({
    deps,
    projectId: id,
    signal: new AbortController().signal,
    requiredOwners: () => {},
  });
  const apply = async () => {
    activation.select(
      catalog.storage === "legacy"
        ? JSON.stringify((await catalog.transportInventory()).revisions)
        : (await catalog.read(fixtureId)).revision,
    );
    await activation.done();
    expect(activation.status()).toBeUndefined();
  };
  await apply();
  expect(await enabled()).toBe(true);
  await seedChoice(id, true, "deleted");
  await apply();
  expect(await enabled()).toBe(false);
});

setupTest("resuming Cloud tool setup never claims another workspace's folder", async () => {
  const { deps } = handle;
  const { id } = await deps.projectService.create({ name: "Other host" });
  await deps.workspaceService.ensureDefault({ project_id: id, name: "Project folder" });
  const path = join(root, "claimed");
  await mkdir(join(path, ".pstdio"), { recursive: true });
  const config = join(path, ".pstdio/config.json");
  const original = JSON.stringify({ project_id: id, workspace_id: crypto.randomUUID() });
  await writeFile(config, original);
  const home = await initializeProjectWorkspace(deps, id, { provider_id: "pstdio.root", params: { path } }, undefined, {
    backgroundTools: true,
  });
  expect(home.setup_error).toContain("already set up");
  await resumeRestoredFolderSetup(deps, id);
  await pendingProjectTools(deps, home.id);
  expect(await readFile(config, "utf8")).toBe(original);
  const retry = await handle.app.request(`/v1/projects/${id}/retry-setup`, { method: "POST" });
  expect((await retry.json()).setup_error).toContain("already set up");
  expect(await readFile(config, "utf8")).toBe(original);
});

setupTest("choosing a folder during Cloud discovery still enables the device defaults", async () => {
  const { deps } = handle;
  const project = { id: crypto.randomUUID(), name: "Joining device" };
  const path = join(root, "first-folder");
  await mkdir(path);
  process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([await extension("default-fixture")]);
  // The folder can be chosen while discovery is still saving its metadata.
  const merging = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  const waitForFolder = async () => {
    merging.resolve();
    await resume.promise;
  };
  const info = { name: project.name, gitRemote: undefined };
  const discovery = () => {
    if (deps.extensionApiMode.storage === "records")
      return {
        storage: "records" as const,
        info,
        async initialize() {
          await waitForFolder();
          await deps.projectInfoService.write(project.id, { name: project.name });
        },
      };
    const document = new Y.Doc();
    writeProjectInfo(document, { name: project.name });
    const state = projectInfoState(document);
    document.destroy();
    const legacy = legacyProjectInfo(deps);
    const merge = legacy.merge;
    legacy.merge = async (...args) => {
      await waitForFolder();
      return merge(...args);
    };
    return { storage: "legacy" as const, info, state };
  };
  const recovery = createRecoveredProject(deps, project, discovery(), new AbortController().signal);
  await merging.promise;
  // Let discovery commit its workspace between the folder's initial lookup and provider creation.
  const getDefault = deps.workspaceService.getDefault;
  deps.workspaceService.getDefault = async (id) => {
    const home = await getDefault(id);
    if (id === project.id && !home) await recovery;
    return home;
  };
  const folder = initializeProjectWorkspace(deps, project.id, { provider_id: "pstdio.root", params: { path } });
  resume.resolve();
  const [workspace] = await Promise.all([folder, recovery]);
  await pendingProjectTools(deps, workspace.id);
  expect(workspace.setup_error).toBeNull();
  expect((await deps.workspaceService.getDefault(project.id))?.id).toBe(workspace.id);
  expect(await deps.extensionService.listEnabledSourcesForProject(project.id)).toContainEqual(
    expect.objectContaining({ installedSource: expect.objectContaining({ extension_id: "example.default-fixture" }) }),
  );
});

setupTest("a downloaded copy still sets up defaults when it becomes local before first open", async () => {
  const { deps } = handle;
  const { id } = await deps.projectService.create({ name: "Downloaded while signed in" });
  const workspace = await ensureRecoveredWorkspace(deps, id);
  process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([await extension("default-fixture")]);
  expect((await deps.accountService.projectSyncStatus(id)).state).toBe("local");
  const response = await handle.app.request(`/v1/projects/${id}/open`, { method: "POST" });
  expect(response.status).toBe(200);
  await pendingProjectTools(deps, workspace.id);
  expect(await deps.extensionService.listEnabledSourcesForProject(id)).toContainEqual(
    expect.objectContaining({ installedSource: expect.objectContaining({ extension_id: "example.default-fixture" }) }),
  );
  expect((await deps.workspaceService.getDefault(id))?.provider_params_json.toolSetupPending).toBeUndefined();
});

setupTest("first folder attachment records pending setup before provisioning", async () => {
  const { deps } = handle;
  const { id } = await deps.projectService.create({ name: "Interrupted attachment" });
  await ensureRecoveredWorkspace(deps, id);
  const path = join(root, "first");
  await mkdir(path);
  const attach = deps.workspaceService.attachInitialProvider;
  deps.workspaceService.attachInitialProvider = async (...args) => {
    await attach(...args);
    throw new Error("Stopped after attachment");
  };
  await expectRejection(initializeProjectWorkspace(deps, id, { provider_id: "pstdio.root", params: { path } })).toThrow(
    "Stopped after attachment",
  );
  deps.workspaceService.attachInitialProvider = attach;
  expect((await deps.workspaceService.getDefault(id))?.provider_params_json).toMatchObject({
    backgroundTools: true,
    toolSetupPending: true,
    restrictedDiscoveryPending: true,
  });
  process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([await extension("default-fixture")]);
  const resumed = await resumeRestoredFolderSetup(deps, id);
  expect(resumed?.provider_state).toBe("ready");
  await pendingProjectTools(deps, resumed!.id);
  expect(await deps.extensionService.listEnabledSourcesForProject(id)).toContainEqual(
    expect.objectContaining({ installedSource: expect.objectContaining({ extension_id: "example.default-fixture" }) }),
  );
});

setupTest("rebinding a recovered project preserves failed tool setup and keeps copied tools disabled", async () => {
  const { deps } = handle;
  const { id, name } = await deps.projectService.create({ name: "Rebind" });
  const folder = join(root, "rebound");
  const fixture = await extension("copied");
  await cp(fixture.source, join(folder, ".pstdio/extensions/copied"), { recursive: true });
  const initial_workspace = { provider_id: "pstdio.root", params: { path: folder } };
  const home = await initializeProjectWorkspace(
    deps,
    id,
    initial_workspace,
    async () => {
      throw new Error("Unfinished defaults");
    },
    { backgroundTools: true },
  );
  await pendingProjectTools(deps, home.id);
  const identity = await (await handle.app.request("/v1/environment")).json();
  const response = await handle.app.request(`/v1/projects/${id}/environment-binding`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...identity, name, initial_workspace }),
  });
  expect(response.status).toBe(200);
  expect((await deps.workspaceService.getDefault(id))?.provider_params_json).toMatchObject({
    toolSetupError: "Unfinished defaults",
    restrictedDiscoveryPending: true,
  });
  // An explicit reopen after fixing the folder must still treat copied tools as untrusted.
  await deps.workspaceService.setSetupError(home.id, "Invalid project configuration");
  await initializeProjectWorkspace(deps, id, initial_workspace);
  expect(
    (await deps.extensionService.listEnabledSourcesForProject(id)).some(
      ({ installedSource }) => installedSource.extension_id === "example.copied",
    ),
  ).toBe(false);
});

setupTest("a skill toggle can finish provisioning while recovered repo discovery waits for the choice", async () => {
  const { deps } = handle;
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  const { id } = await deps.projectService.create({ name: "Overlapping maintenance" });
  const folder = join(root, "overlap");
  const fixture = await extension("discovered");
  await cp(fixture.source, join(folder, ".pstdio/extensions/discovered"), { recursive: true });
  const installing = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const home = await initializeProjectWorkspace(
    deps,
    id,
    { provider_id: "pstdio.root", params: { path: folder } },
    async () => {
      installing.resolve();
      await finish.promise;
      return [];
    },
    { backgroundTools: true },
  );
  await installing.promise;
  try {
    await withProjectExtensionChoices(deps.extensionService, id, async () => {
      finish.resolve();
      // Let the background continuation enqueue its next phase before the toggle requests provisioning.
      await Bun.sleep(0);
      const maintenance = inProjectWorkspaceQueue(deps, id, async () => true);
      expect(await Promise.race([maintenance, Bun.sleep(1500).then(() => false)])).toBe(true);
    });
  } finally {
    await pendingProjectTools(deps, home.id);
  }
  expect((await deps.workspaceService.getDefault(id))?.provider_params_json.toolSetupPending).toBeUndefined();
  expect(
    (await deps.extensionService.listProjectExtensionInstances(id)).find(
      ({ installedSource }) => installedSource.extension_id === "example.discovered",
    )?.instance.enabled,
  ).toBe(false);
});

setupTest("a recovered folder is blocked when its folder identity changes during tool setup", async () => {
  const { deps } = handle;
  const { id } = await deps.projectService.create({ name: "Changed folder" });
  const path = join(root, "changed");
  await mkdir(path);
  const home = await initializeProjectWorkspace(
    deps,
    id,
    { provider_id: "pstdio.root", params: { path } },
    async () => {
      await writeFile(
        join(path, ".pstdio/config.json"),
        JSON.stringify({ project_id: crypto.randomUUID(), workspace_id: crypto.randomUUID() }),
      );
      return [];
    },
    { backgroundTools: true },
  );
  await pendingProjectTools(deps, home.id);
  await expectRejection(resolveLocalWorkspaceTarget(deps, { projectId: id }, "file")).toThrow(
    "no ready local file target",
  );
  expect((await deps.workspaceService.getDefault(id))?.setup_error).toBeTruthy();
});

setupTest("interrupted Cloud defaults resume without blocking workspace maintenance", async () => {
  const { deps } = handle;
  const { id } = await deps.projectService.create({ name: "Interrupted" });
  await deps.workspaceService.ensureDefault({ project_id: id, name: "Project folder" });
  const path = join(root, "folder");
  await mkdir(path);
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const home = await initializeProjectWorkspace(
    deps,
    id,
    { provider_id: "pstdio.root", params: { path } },
    async () => {
      started.resolve();
      await finish.promise;
      return [];
    },
    { backgroundTools: true },
  );
  await started.promise;
  try {
    expect(home.provider_params_json.toolSetupPending).toBe(true);
    expect(home.provider_params_json.restrictedDiscoveryPending).toBe(true);
    let drained = false;
    let stopped = false;
    const removal = deps.projectService.work.drain(id).then(() => {
      drained = true;
    });
    const shutdown = deps.projectService.drainSetups().then(() => {
      stopped = true;
    });
    await inProjectWorkspaceQueue(deps, id, async () => {});
    expect({ drained, stopped }).toEqual({ drained: false, stopped: false });
    finish.resolve();
    await Promise.all([removal, shutdown]);
  } finally {
    finish.resolve();
    await pendingProjectTools(deps, home.id);
  }
  // Restore the durable state as it was when the host exited mid-install.
  await deps.workspaceService.updateProviderProjection(home.id, { provider_params_json: home.provider_params_json });
  process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([await extension("default-fixture")]);
  await resumeRestoredFolderSetup(deps, id);
  await pendingProjectTools(deps, home.id);
  expect((await deps.workspaceService.getDefault(id))?.provider_params_json.toolSetupPending).toBeUndefined();
  expect((await deps.workspaceService.getDefault(id))?.provider_params_json.restrictedDiscoveryPending).toBeUndefined();
  expect(await deps.extensionService.listEnabledSourcesForProject(id)).toContainEqual(
    expect.objectContaining({ installedSource: expect.objectContaining({ extension_id: "example.default-fixture" }) }),
  );
});

setupCases(["disabled", "repo disabled", "repo removed", "removed", "deleted", "retry", "invalid config"])(
  "a recovered folder preserves the published tool choice (%s)",
  async (choice) => {
    const { deps } = handle;
    const { id } = await deps.projectService.create({ name: "Published choice" });
    await deps.workspaceService.ensureDefault({ project_id: id, name: "Project folder" });
    const fixture = await extension("shared-fixture");
    if (choice.startsWith("repo ")) {
      const path = join(fixture.source, "package.json");
      await writeFile(path, JSON.stringify({ ...JSON.parse(await readFile(path, "utf8")), pstdio: { scope: "repo" } }));
    }
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([fixture]);
    const removal = choice === "deleted" ? "deleted" : "removed";
    await seedChoice(id, false, choice.endsWith("disabled") ? undefined : removal);
    if (choice === "retry") await retryProjectExtensions(deps, id, true);
    const path = join(root, "folder");
    await mkdir(path);
    const config = join(path, ".pstdio/config.json");
    if (choice === "invalid config") {
      await mkdir(join(path, ".pstdio"));
      await writeFile(config, "invalid");
    }
    const folder = await initializeProjectWorkspace(
      deps,
      id,
      { provider_id: "pstdio.root", params: { path } },
      undefined,
      {
        backgroundTools: true,
      },
    );
    if (choice === "invalid config") {
      expect(folder.setup_error).toContain("not a valid");
      await rm(config);
      const response = await handle.app.request(`/v1/projects/${id}/retry-setup`, { method: "POST" });
      expect(response.status).toBe(200);
    }
    await pendingProjectTools(deps, folder.id);
    const instances = await deps.extensionService.listProjectExtensionInstances(id);
    expect(
      instances.find(({ installedSource }) => installedSource.extension_id === "example.shared-fixture")?.instance
        .enabled,
    ).toBe(false);
    expect((await deps.workspaceService.getDefault(id))?.provider_params_json.toolSetupError).toBeUndefined();
  },
);

const open = (initial_workspace: { provider_id: string; params: Record<string, unknown> }) =>
  handle.app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ initial_workspace }),
  });

setupTest("setup retry preserves a disabled provider when its default moves to user scope", async () => {
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  const fixture = await extension("shared-fixture");
  const project = await handle.deps.projectService.create({ name: "Existing project" });
  const previousPath = join(root, "project/.pstdio/extensions/shared-fixture");
  await cp(fixture.source, previousPath, { recursive: true });
  const previous = await handle.deps.extensionService.enableInstalledSourceForProject({
    displayName: "Shared fixture",
    extensionId: "example.shared-fixture",
    installName: "shared-fixture",
    manifest: { id: "example.shared-fixture" },
    name: "shared-fixture",
    projectId: project.id,
    sourcePath: previousPath,
  });
  await handle.deps.extensionService.setProjectExtensionEnabled(previous.instance.id, false);
  process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([fixture]);

  expect(await retryProjectExtensions(handle.deps, project.id)).toEqual([]);

  const instances = await handle.deps.extensionService.listProjectExtensionInstances(project.id);
  expect(instances).toHaveLength(2);
  expect(instances.every(({ instance }) => !instance.enabled)).toBe(true);
  expect(instances.find(({ instance }) => instance.id === previous.instance.id)).toBeDefined();
  const shared = instances.find(
    ({ installedSource }) => installedSource.source_path === join(root, "home/extensions/shared-fixture"),
  )!;
  expect(shared).toBeDefined();
  await handle.deps.extensionService.setProjectExtensionEnabled(shared.instance.id, true);
  expect(
    (await handle.deps.extensionService.getProjectExtensionInstance(project.id, shared.instance.id))?.instance.enabled,
  ).toBe(true);
});

setupCases(["unchanged", "changed", "registered", "disabled"])(
  "a resumed recovery trusts only unchanged defaults installed before discovery (%s)",
  async (mode) => {
    const changed = mode === "changed";
    const { deps } = handle;
    const { id } = await deps.projectService.create({ name: "Interrupted discovery" });
    const fixture = await extension("recovered-default");
    const manifest = join(fixture.source, "package.json");
    await writeFile(
      manifest,
      JSON.stringify({ ...JSON.parse(await readFile(manifest, "utf8")), pstdio: { scope: "repo" } }),
    );
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([fixture]);
    const folder = join(root, "recovery");
    await mkdir(folder);
    const target = join(folder, ".pstdio/extensions/recovered-default/extension.ts");
    const initial = { provider_id: "pstdio.root", params: { path: folder } };
    const list = deps.extensionService.listProjectExtensionInstances;
    const register = deps.extensionService.syncInstalledSourceForProject;
    if (mode === "registered" || mode === "disabled") {
      deps.extensionService.syncInstalledSourceForProject = async (...args) => {
        const row = await register(...args);
        if (row && row.installedSource.extension_id === "example.recovered-default")
          throw new Error("Interrupted after installing the default");
        return row;
      };
    } else
      deps.extensionService.listProjectExtensionInstances = async (...args) => {
        if (await Bun.file(target).exists()) throw new Error("Interrupted after installing the default");
        return list(...args);
      };
    try {
      const interrupted = await initializeProjectWorkspace(deps, id, initial, undefined, { restored: true });
      expect(interrupted.setup_error).toBe("Interrupted after installing the default");
    } finally {
      deps.extensionService.listProjectExtensionInstances = list;
      deps.extensionService.syncInstalledSourceForProject = register;
    }
    if (mode === "disabled") {
      const row = (await list(id)).find(
        ({ installedSource }) => installedSource.extension_id === "example.recovered-default",
      )!;
      await deps.extensionService.setProjectExtensionEnabled(row.instance.id, false);
    }
    const marker = join(root, "modified-tool-ran");
    if (changed)
      await writeFile(
        target,
        `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "ran"); export default {};`,
      );
    const result = await initializeProjectWorkspace(deps, id, initial);
    expect(result.setup_error).toBeNull();
    const installed = await list(id);
    expect(
      installed.find((row) => row.installedSource.extension_id === "example.recovered-default")?.instance.enabled,
    ).toBe(!changed && mode !== "disabled");
    expect(await Bun.file(marker).exists()).toBe(false);
  },
);

setupTest("an interrupted restored folder still registers copied tools as disabled when setup is retried", async () => {
  process.env.PSTDIO_DEFAULT_EXTENSIONS = "[]";
  const fixture = await extension("copied-tool");
  const project = await handle.deps.projectService.create({ name: "Restored project" });
  const folder = join(root, "restored");
  await cp(fixture.source, join(folder, ".pstdio/extensions/copied-tool"), { recursive: true });
  const marker = join(root, "copied-tool-ran");
  await writeFile(
    join(folder, ".pstdio/extensions/copied-tool/extension.ts"),
    `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(marker)}, "ran");\nexport default {};\n`,
  );
  const initial = { provider_id: "pstdio.root", params: { path: folder } };
  const failed = await initializeProjectWorkspace(
    handle.deps,
    project.id,
    initial,
    async () => {
      throw new Error("Interrupted before repo discovery");
    },
    { restored: true },
  );
  expect(failed.setup_error).toBe("Interrupted before repo discovery");

  await provisionProjectWorkspaces(handle.deps, project.id);
  expect((await handle.deps.workspaceService.getDefault(project.id))?.setup_error).toBe(
    "Interrupted before repo discovery",
  );

  const retried = await initializeProjectWorkspace(handle.deps, project.id, initial);
  expect(retried.setup_error).toBeNull();
  const instances = await handle.deps.extensionService.listProjectExtensionInstances(project.id);
  expect(instances.map(({ instance }) => instance.enabled)).toEqual([false]);
  expect(await Bun.file(marker).exists()).toBe(false);
});

setupCases(["skipped", "required"])(
  "first project creation reuses defaults when dependency installation is %s",
  async (installation) => {
    const fixture = { ...(await extension("installed-fixture")), force: true, skipInstall: installation === "skipped" };
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([fixture]);
    await installDefaultExtensions({ extensionApiMode: handle.deps.extensionApiMode });
    const installedNote = join(root, "home/extensions/installed-fixture/local-note.txt");
    await writeFile(installedNote, "Keep the installed source");
    await rm(join(root, "home/extensions/installed-fixture/node_modules"), { recursive: true, force: true });
    const folder = join(root, "first-project");
    await mkdir(folder);

    const response = await open({ provider_id: "pstdio.root", params: { path: folder } });

    expect(response.status).toBe(201);
    expect(await readFile(installedNote, "utf8")).toBe("Keep the installed source");
    const project = await response.json();
    const instances = await handle.deps.extensionService.listProjectExtensionInstances(project.id);
    expect(instances).toHaveLength(1);
    expect(instances[0].instance.enabled).toBe(true);
  },
);

setupCases([false, true])(
  "first project creation completes an interrupted default installation (recovered: %s)",
  async (recovered) => {
    if (recovered) {
      const { id } = await handle.deps.projectService.create({ name: "Unopened recovery" });
      await ensureRecoveredWorkspace(handle.deps, id);
    }
    const fixture = { ...(await extension("interrupted-fixture")), force: true };
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([fixture]);
    const target = join(root, "home/extensions/interrupted-fixture");
    await mkdir(target, { recursive: true });
    await writeFile(join(target, "extension.ts"), "export default {};");
    const folder = join(root, "first-project");
    await mkdir(folder);

    const response = await open({ provider_id: "pstdio.root", params: { path: folder } });

    expect(response.status).toBe(201);
    const project = await response.json();
    const instances = await handle.deps.extensionService.listProjectExtensionInstances(project.id);
    expect(instances).toHaveLength(1);
    expect(instances[0].instance.enabled).toBe(true);
    expect(JSON.parse(await readFile(join(target, "package.json"), "utf8")).name).toBe("interrupted-fixture");
  },
);

setupTest("initial project setup enables defaults discovered before workspace initialization", async () => {
  process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([await extension("healthy-fixture")]);
  await installDefaultExtensions({ extensionApiMode: handle.deps.extensionApiMode });
  const folder = join(root, "project");
  await mkdir(folder);
  const project = await handle.deps.projectService.create({ name: "Project" }, async (project) => {
    await syncInstalledExtensionsForProject({
      extensionApiMode: handle.deps.extensionApiMode,
      extensionService: handle.deps.extensionService,
      projectId: project.id,
    });
    const discovered = await handle.deps.extensionService.listProjectExtensionInstances(project.id);
    expect(discovered).toHaveLength(1);
    expect(discovered[0].instance.enabled).toBe(false);

    await initializeProjectWorkspace(
      handle.deps,
      project.id,
      { provider_id: "pstdio.root", params: { path: folder } },
      () => setupProjectExtensions(handle.deps, project.id, true),
    );
  });
  const initialized = await handle.deps.extensionService.listProjectExtensionInstances(project.id);
  expect(initialized[0].instance.enabled).toBe(true);
  expect(await handle.deps.workspaceService.getDefault(project.id)).toMatchObject({
    initializing: false,
    setup_error: null,
    provider_state: "ready",
  });
});

setupTest(
  "retries failed default extension setup without replacing the project or enabling disabled tools",
  async () => {
    const broken = await extension("broken-fixture", true);
    const healthy = await extension("healthy-fixture");
    process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([broken, healthy]);
    const folder = join(root, "project");
    await mkdir(folder);
    const initial = { provider_id: "pstdio.root", params: { path: folder } };
    const first = await open(initial);
    expect(first.status).toBe(201);
    const project = await first.json();
    expect(project.extension_warnings).toEqual([
      expect.objectContaining({
        code: "extension_setup_failed",
        extension: "broken-fixture",
      }),
    ]);
    const failed = await handle.deps.workspaceService.getDefault(project.id);
    expect(failed?.initializing).toBe(false);
    expect(failed?.setup_error).toContain("missing-dependency");
    const failedRetry = await open(initial);
    expect(failedRetry.status).toBe(200);
    expect(await failedRetry.json()).toMatchObject({
      id: project.id,
      extension_warnings: [
        {
          code: "extension_setup_failed",
          extension: "broken-fixture",
          message: expect.stringContaining("missing-dependency"),
        },
      ],
    });
    expect((await handle.deps.workspaceService.getDefault(project.id))?.setup_error).toContain("missing-dependency");

    const installed = await handle.deps.extensionService.listProjectExtensionInstances(project.id);
    const healthyInstance = installed.find((entry) => entry.installedSource.install_name === "healthy-fixture")!;
    await handle.deps.extensionService.setProjectExtensionEnabled(healthyInstance.instance.id, false);
    const userFile = join(root, "home/extensions/healthy-fixture/user-edit.txt");
    await writeFile(userFile, "preserve");
    await writeFile(join(broken.source, "extension.ts"), "export default {};");

    const retry = await open(initial);
    expect(retry.status).toBe(200);
    expect((await retry.json()).id).toBe(project.id);
    expect(await handle.deps.workspaceService.getDefault(project.id)).toMatchObject({
      id: failed!.id,
      initializing: false,
      setup_error: null,
      provider_state: "ready",
    });
    const recovered = await handle.deps.extensionService.listProjectExtensionInstances(project.id);
    expect(recovered.find((entry) => entry.installedSource.install_name === "broken-fixture")?.instance.enabled).toBe(
      true,
    );
    expect(recovered.find((entry) => entry.instance.id === healthyInstance.instance.id)?.instance.enabled).toBe(false);
    expect(await readFile(userFile, "utf8")).toBe("preserve");

    const reopened = await open(initial);
    expect(reopened.status).toBe(200);
    expect(
      (await handle.deps.extensionService.listProjectExtensionInstances(project.id)).find(
        (entry) => entry.instance.id === healthyInstance.instance.id,
      )?.instance.enabled,
    ).toBe(false);
    expect(await handle.deps.projectService.list()).toHaveLength(1);
  },
);

setupTest("remote project creation retains extension setup failures on its initial workspace", async () => {
  const remote = await extension("remote-fixture");
  await writeFile(
    join(remote.source, "extension.ts"),
    `const ready = (providerRef) => ({
      state: "ready", executionKind: "remote", providerRef,
      capabilities: { files: "none", diff: false, merge: false, rebase: false, delete: true },
    });
    export default { workspaceTypes: [{
      id: "remote", ref: { kind: "workspace-type", id: "remote" }, label: "Remote",
      create: (_ctx, input) => ready({ version: 1, data: { remoteId: input.workspaceId } }),
      resolve: (_ctx, input) => ready(input.providerRef),
    }] };`,
  );
  process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([remote, await extension("broken-fixture", true)]);
  const providerId = "example.remote-fixture.workspace-type.remote";
  const response = await open({ provider_id: providerId, params: {} });
  expect(response.status).toBe(201);
  const project = await response.json();
  expect(project.extension_warnings).toHaveLength(1);
  const workspace = await handle.deps.workspaceService.getDefault(project.id);
  expect(workspace).toMatchObject({ provider_id: providerId, provider_state: "ready", execution_kind: "remote" });
  expect(workspace?.setup_error).toContain("missing-dependency");
  expect(await handle.deps.projectService.get(project.id)).not.toBeNull();
});

setupTest("new projects run opened hooks after installing their default extensions exactly once", async () => {
  const fixture = await extension("opened-fixture");
  const records = handle.deps.extensionApiMode.storage === "records";
  const increment = records
    ? `const records = ctx.storage.records;
       const count = (await records.get("opened"))?.value.count ?? 0;
       await records.commit({ operationId: records.ids.create(), edits:[{id:"opened",kind:"counter",replace:{count:count+1}}] });`
    : `const count = (await ctx.storage.get("opened")) ?? 0; await ctx.storage.set("opened", count + 1);`;
  await writeFile(
    join(fixture.source, "extension.ts"),
    `export default { storage: ${records ? "{ kinds: { counter: {} } }" : "{}"}, hooks: [{
    id: "opened", ref: { kind: "hook", id: "opened" }, event: { extensionId: "pstdio", kind: "event", id: "project.opened" },
    async run(ctx) { ${increment} await ctx.projectFiles.writeText("opened.txt", String(count + 1)); }
  }] };`,
  );
  process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([fixture]);
  const folder = join(root, "opened-project");
  await mkdir(folder);
  const response = await open({ provider_id: "pstdio.root", params: { path: folder } });
  expect(response.status).toBe(201);
  const project = await response.json();
  expect(await readFile(join(folder, "opened.txt"), "utf8")).toBe("1");
  handle.deps.extensionRuntimeCatalog.invalidate({ projectId: project.id, reason: "runtime_refresh" });
  await handle.deps.extensionRuntimeCatalog.activate(project.id);
  expect(await readFile(join(folder, "opened.txt"), "utf8")).toBe("1");
});

setupCases([false, true])("recovery retries an unfinished default unless explicitly disabled (%s)", async (disable) => {
  const { deps } = handle;
  const { id } = await deps.projectService.create({ name: "Interrupted adoption" });
  const renamed = await extension("pstdio-planner");
  const manifest = join(renamed.source, "package.json");
  await writeFile(
    manifest,
    JSON.stringify({ ...JSON.parse(await readFile(manifest, "utf8")), publisher: "pstdio", name: "planner" }),
  );
  process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([await extension("partial"), renamed]);
  const catalog = deps.extensionRuntimeCatalog;
  const validate = catalog.validateResourcePrefixes;
  catalog.validateResourcePrefixes = async (target, source) => {
    if (source.extension_id === "example.partial") throw new Error("Prefix in use");
    await validate(target, source);
  };
  try {
    await expectRejection(setupProjectExtensions(deps, id, true, new Set(), true)).toThrow("Prefix in use");
  } finally {
    catalog.validateResourcePrefixes = validate;
  }
  const lookup = async (name: string) =>
    (await deps.extensionService.listProjectExtensionInstances(id)).find(
      ({ installedSource }) => installedSource.extension_id === name,
    )!.instance;
  const partial = await lookup("example.partial");
  expect(partial.enabled).toBe(false);
  if (disable) await deps.extensionService.setProjectExtensionEnabled(partial.id, false);
  expect(await retryProjectExtensions(deps, id, true)).toEqual([]);
  expect((await lookup("example.partial")).enabled).toBe(!disable);
  expect((await lookup("pstdio.planner")).enabled).toBe(true);
});
