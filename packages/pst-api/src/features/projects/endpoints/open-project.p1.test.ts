import { expect } from "bun:test";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createSharedArtifactMount } from "../../../services/shared-files/artifact-mount";
import { testProjectHome } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { resolveLocalWorkspaceTarget } from "../../extensions/command-environment/workspace-target";
import { provisionProjectWorkspaces } from "../../workspaces/provision-coordinator";
import { pendingProjectTools, resumeRestoredFolderSetup } from "../project-folder";

const openingFixture = (app: EndpointApp, root: string) => {
  const recoveredProject = async (gitRemote?: string) => {
    const project = await app.deps.projectService.create({ name: "Shared notes" });
    const workspace = await app.deps.workspaceService.ensureDefault({
      project_id: project.id,
      name: "Project folder",
    });
    await app.deps.projectInfoService.write(project.id, { name: project.name, gitRemote });
    return { project, workspace };
  };
  const open = (id: string) => app.app.request(`/v1/projects/${id}/open`, { method: "POST" });

  return { app, root, recoveredProject, open };
};
type Opening = ReturnType<typeof openingFixture>;
const testOpening = (name: string, run: (fixture: Opening) => Promise<void>) =>
  testProjectHome(name, async ({ open, root }) => {
    const app = await open();
    try {
      await run(openingFixture(app, root));
    } finally {
      await app.close();
    }
  });

for (const remote of [undefined, "git@example.test:team/private.git"]) {
  testOpening(
    `opening a recovered project attaches one local folder without cloning (${remote})`,
    async ({ open, recoveredProject }) => {
      const { project, workspace } = await recoveredProject(remote);
      const responses = await Promise.all([open(project.id), open(project.id)]);
      expect(responses.map((response) => response.status)).toEqual([200, 200]);
      const [first, second] = await Promise.all(responses.map((response) => response.json()));
      expect(first.id).toBe(workspace.id);
      expect(second.root_path).toBe(first.root_path);
      expect(first.root_path).toBeTruthy();
      expect(first.initializing).toBe(false);
      expect(first.setup_error).toBeNull();
      expect(JSON.parse(await readFile(join(first.root_path, ".pstdio/config.json"), "utf8"))).toMatchObject({
        project_id: project.id,
        workspace_id: workspace.id,
      });
      await writeFile(join(first.root_path, "local.txt"), "Keep my edits");
      expect((await (await open(project.id)).json()).root_path).toBe(first.root_path);
      expect(await readFile(join(first.root_path, "local.txt"), "utf8")).toBe("Keep my edits");
      const other = await recoveredProject();
      expect((await (await open(other.project.id)).json()).root_path).not.toBe(first.root_path);
    },
  );
}
testOpening(
  "a downloaded project opens its folder while project tools are blocked or fail",
  async ({ app, open, recoveredProject }) => {
    const { project, workspace } = await recoveredProject();
    const status = app.deps.accountService.projectSyncStatus;
    const catalog = app.deps.extensionRuntimeCatalog.get;
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    app.deps.accountService.projectSyncStatus = (id, ...args) =>
      id === project.id ? Promise.resolve({ state: "synced", offlineReady: true }) : status(id, ...args);
    app.deps.extensionRuntimeCatalog.get = async (id, ...args) => {
      if (id !== project.id) return catalog(id, ...args);
      started.resolve();
      await finish.promise;
      throw new Error("Project tool failed to load");
    };
    try {
      const response = await open(project.id);
      expect(response.status).toBe(200);
      const opened = await response.json();
      expect(opened).toMatchObject({ id: workspace.id, initializing: false, setup_error: null });
      await started.promise;
      expect(JSON.parse(await readFile(join(opened.root_path, ".pstdio/config.json"), "utf8"))).toMatchObject({
        project_id: project.id,
      });
      finish.resolve();
      await pendingProjectTools(app.deps, workspace.id);
      const folder = await resolveLocalWorkspaceTarget(app.deps, { projectId: project.id }, "file");
      expect(folder.root).toBe(opened.root_path);
      expect(folder.workspace.provider_params_json.toolSetupError).toBe("Project tool failed to load");
      expect((await open(project.id)).status).toBe(200);
    } finally {
      finish.resolve();
      await pendingProjectTools(app.deps, workspace.id);
      app.deps.accountService.projectSyncStatus = status;
      app.deps.extensionRuntimeCatalog.get = catalog;
    }
  },
);

testOpening(
  "opening an already bound project preserves its folder and workspace identity",
  async ({ app, root, open, recoveredProject }) => {
    const { project, workspace } = await recoveredProject();
    const path = join(root, "existing");
    await mkdir(path);
    const attached = await app.app.request(`/v1/projects/${project.id}/initial-workspace`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ provider_id: "pstdio.root", params: { path } }),
    });
    expect(attached.status).toBe(201);
    const response = await open(project.id);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: workspace.id, root_path: await realpath(path) });
  },
);

const checkRestoreBeforeReady =
  (retry: "fresh" | "failed" | "interrupted" | "binding") =>
  async ({ app, root, open, recoveredProject }: Opening) => {
    const { project, workspace } = await recoveredProject();
    const source = await mkdtemp(join(root, "extension-"));
    await writeFile(
      join(source, "package.json"),
      JSON.stringify({
        name: "documents",
        publisher: "example",
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: `^${app.deps.extensionApiMode.apiVersion}` },
      }),
    );
    await writeFile(
      join(source, "extension.ts"),
      `export default {
    artifactMounts: [
      { id: "notes", ref: { kind: "artifact-mount", id: "notes" }, path: "notes", label: "Notes" },
      { id: "artifacts", ref: { kind: "artifact-mount", id: "artifacts" }, path: "artifacts", label: "Artifacts" }
    ]
  };`,
    );
    const enabled = await app.app.request(`/v1/projects/${project.id}/extensions/installed/documents/enable`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        displayName: "Documents",
        extensionId: "example.documents",
        manifest: { id: "example.documents", name: "documents" },
        name: "documents",
        sourceKind: "local_path",
        sourcePath: source,
        sourceRef: null,
        version: "1.0.0",
      }),
    });
    expect(enabled.status).toBe(200);
    // Seed the durable journal as a download would, with a different filesystem copy.
    for (const [mountPath, path, content] of [
      ["notes", "note/content.md", "# Shared note"],
      ["artifacts", "page.html", "<h1>Shared artifact</h1>"],
    ]) {
      const mount = createSharedArtifactMount(app.deps, {
        projectId: project.id,
        extensionId: "example.documents",
        repoRoot: join(root, "other-device"),
        name: "documents",
        mountPath,
        mountPaths: ["notes", "artifacts"],
      });
      await mount.writeText(path!, content!);
    }
    const folder = join(process.env.PSTDIO_HOME!, "projects", `project-${project.id}`, ".pstdio");
    const restored = join(folder, "extension-storage/example.documents");
    if (retry !== "fresh") {
      const config = join(folder, "config.json");
      await mkdir(folder, { recursive: true });
      await writeFile(config, JSON.stringify({ project_id: "another-project" }));
      expect((await open(project.id)).status).toBe(400);
      await rm(config);
      if (retry === "interrupted" || retry === "binding") {
        // A host exit during first setup leaves the binding initializing, without a recorded failure.
        await app.deps.workspaceService.setSetupError(workspace.id, null);
        await app.deps.workspaceService.setInitializing(workspace.id, true);
        if (retry === "binding")
          await app.deps.workspaceService.updateProviderProjection(workspace.id, {
            provider_state: "provisioning",
            provider_operation_id: crypto.randomUUID(),
            provider_operation_kind: "create",
          });
      }
    }
    const premature: string[] = [];
    const unsubscribe = app.deps.eventBus.subscribe((event) => {
      if (event.table !== "workspaces") return;
      const row = event.data as {
        id?: string;
        root_path?: string;
        initializing?: boolean;
        setup_error?: string | null;
        provider_state?: string;
      };
      if (
        row.id === workspace.id &&
        row.root_path &&
        row.provider_state === "ready" &&
        row.initializing === false &&
        !row.setup_error &&
        !existsSync(join(restored, "notes/note/content.md"))
      )
        premature.push(row.id);
    });
    if (retry === "interrupted") {
      await provisionProjectWorkspaces(app.deps, project.id);
      expect((await app.deps.workspaceService.getDefault(project.id))?.initializing).toBe(true);
      await resumeRestoredFolderSetup(app.deps, project.id);
      expect(existsSync(join(restored, "notes/note/content.md"))).toBe(true);
    }
    const response = await open(project.id);
    unsubscribe();
    expect(premature).toEqual([]);
    expect(response.status).toBe(200);
    const home = await response.json();
    const stored = join(home.root_path, ".pstdio/extension-storage/example.documents");
    expect(await readFile(join(stored, "notes/note/content.md"), "utf8")).toBe("# Shared note");
    expect(await readFile(join(stored, "artifacts/page.html"), "utf8")).toBe("<h1>Shared artifact</h1>");
  };

testOpening(
  "opening restores downloaded notes and artifacts before returning a ready folder",
  checkRestoreBeforeReady("fresh"),
);
testOpening(
  "retrying a failed first open restores downloaded files before admitting sessions",
  checkRestoreBeforeReady("failed"),
);

testOpening(
  "an interrupted first setup still restores files before admitting sessions",
  checkRestoreBeforeReady("interrupted"),
);

testOpening(
  "opening resumes a partially bound root without passing restore state as provider inputs",
  checkRestoreBeforeReady("binding"),
);

testOpening(
  "a failed folder setup can be retried without replacing project identity",
  async ({ app, open, recoveredProject }) => {
    const { project, workspace } = await recoveredProject();
    const path = join(process.env.PSTDIO_HOME!, "projects", `project-${project.id}`);
    await mkdir(join(path, ".pstdio"), { recursive: true });
    await writeFile(join(path, ".pstdio/config.json"), JSON.stringify({ project_id: "another-project" }));
    const failed = await open(project.id);
    expect(failed.status).toBe(400);
    expect((await failed.json()).error).toContain("another Prompt Studio project");
    expect((await app.deps.workspaceService.getDefault(project.id))?.id).toBe(workspace.id);
    await rm(join(path, ".pstdio/config.json"));
    const retried = await open(project.id);
    expect(retried.status).toBe(200);
    expect(await retried.json()).toMatchObject({
      id: workspace.id,
      root_path: await realpath(path),
      setup_error: null,
      initializing: false,
    });
  },
);
