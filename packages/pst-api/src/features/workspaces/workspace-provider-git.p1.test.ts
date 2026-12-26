import { expect } from "bun:test";
import { existsSync } from "node:fs";
import { chmod, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { expectRejection } from "../../test-utils/expect-rejection";
import { enableGitWorkspaceProvider } from "../../test-utils/git-workspace-provider.fixture";
import { testProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { createProjectExtensionLifecycle } from "../extensions/project-extension-lifecycle";
import { provisionProviderWorkspace } from "./workspace-provider-creation";
import { resolveWorkspaceExecutionTarget } from "./workspace-provider-execution-target";
import { deleteProviderBackedWorkspace } from "./workspace-provider-lifecycle";
import { reconcileProviderWorkspaces } from "./workspace-provider-reconciliation";

const prepareGit = async (handle: EndpointApp, root: string) => {
  const sourceFolder = join(root, "project");
  const post = (path: string, data: unknown) =>
    handle.app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(data),
    });
  const git = async (...args: string[]) => {
    const child = Bun.spawn(["git", ...args], { cwd: sourceFolder, stdout: "pipe", stderr: "pipe" });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (code) throw new Error(stderr);
    return stdout.trim();
  };
  await mkdir(sourceFolder);
  await git("init", "-b", "main");
  await git("config", "user.email", "fixture@example.test");
  await git("config", "user.name", "Fixture");
  await git("config", "core.autocrlf", "false");
  await writeFile(join(sourceFolder, "README.md"), "Original project\n");
  await git("add", ".");
  await git("commit", "-m", "Initial project");
  const created = await post("/v1/projects", {
    name: "Git provider",
    initial_workspace: { provider_id: "pstdio.root", params: { path: sourceFolder } },
  });
  expect(created.status, await created.clone().text()).toBe(201);
  const projectId = (await created.json()).id;
  return { projectId, sourceFolder, post, git };
};
const shellQuote = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;

testProjectHome(
  "a real checkout hook cannot grant execution outside the provider-owned directory",
  async ({ root: base, open }) => {
    const root = await realpath(base);
    const handle = await open();
    try {
      await handle.startupSettled;
      const { sourceFolder, post, git } = await prepareGit(handle, root);

      const folder = join(sourceFolder, "docs");
      await mkdir(folder);
      await writeFile(join(folder, "notes.txt"), "Nested project\n");
      await git("add", "docs");
      await git("commit", "-m", "Add nested project");
      const outside = join(root, "outside");
      await mkdir(outside);
      await writeFile(join(outside, "notes.txt"), "Outside files\n");
      const hook = join(sourceFolder, ".git", "hooks", "post-checkout");
      const hookSource = `const { rmSync, symlinkSync } = require("node:fs"); rmSync("docs", { recursive: true, force: true }); symlinkSync(${JSON.stringify(outside)}, "docs", ${JSON.stringify(process.platform === "win32" ? "junction" : "dir")});`;
      await writeFile(
        hook,
        `#!/bin/sh\n${shellQuote(process.execPath.replaceAll("\\", "/"))} -e ${shellQuote(hookSource)}\n`,
      );
      await chmod(hook, 0o755);
      try {
        const project = await post("/v1/projects", {
          name: "Nested Git project",
          initial_workspace: { provider_id: "pstdio.root", params: { path: folder } },
        });
        expect(project.status).toBe(201);
        const { id } = await project.json();
        await enableGitWorkspaceProvider(handle, id);
        const created = await post("/v1/workspaces", {
          project_id: id,
          provider_id: "pstdio.worktree",
          params: { base: "HEAD" },
        });
        expect(created.status).toBe(202);
        const workspace = await created.json();
        expect(workspace).toMatchObject({ provider_state: "failed", provider_error_json: { retryable: true } });
        expect(await realpath(join(workspace.provider_ref_json.data.worktreeRoot, "docs"))).toBe(outside);
        expect(await resolveWorkspaceExecutionTarget(handle.deps, workspace.id)).toBeUndefined();
        expect(existsSync(join(outside, ".pstdio"))).toBe(false);
        await deleteProviderBackedWorkspace(handle.deps, workspace);
        expect(await readFile(join(outside, "notes.txt"), "utf8")).toBe("Outside files\n");
        expect(existsSync(workspace.provider_ref_json.data.worktreeRoot)).toBe(false);
      } finally {
        await rm(hook, { force: true });
      }
    } finally {
      await handle.close();
    }
  },
  30000,
);
testProjectHome(
  "installed Git lifecycle uses the public provider for existing IDs and preserves checkout identity across restart",
  async ({ root, open }) => {
    let handle = await open();
    try {
      await handle.startupSettled;
      const { projectId, sourceFolder, git, post } = await prepareGit(handle, await realpath(root));

      const providers = async () =>
        (await (await handle.app.request(`/v1/projects/${projectId}/workspace-providers/query`)).json()).items;
      expect(await providers()).toEqual([]);
      await enableGitWorkspaceProvider(handle, projectId);
      expect(await providers()).toMatchObject([{ id: "pstdio.worktree", params: { base: { defaultValue: "main" } } }]);
      const created = await post("/v1/workspaces", {
        project_id: projectId,
        provider_id: "pstdio.worktree",
        params: { base: "HEAD" },
      });
      expect(created.status).toBe(201);
      const workspace = await created.json();
      expect(workspace).toMatchObject({ provider_state: "ready", execution_kind: "local", provider_error_json: null });
      expect(await readFile(join(workspace.root_path, "README.md"), "utf8")).toBe("Original project\n");
      const ref = workspace.provider_ref_json;
      const { base: _base, branch: _branch, ...legacyData } = ref.data;
      await handle.deps.workspaceService.updateProviderProjection(workspace.id, {
        provider_ref_json: { version: 1, data: { providerId: "pstdio.worktree", ...legacyData } },
      });
      await handle.close();
      handle = await open();
      await handle.startupSettled;
      await reconcileProviderWorkspaces(handle.deps, projectId, { workspaceId: workspace.id });
      const reopened = await handle.deps.workspaceService.get(workspace.id);
      expect(reopened).toMatchObject({
        id: workspace.id,
        root_path: workspace.root_path,
        branch: workspace.branch,
        provider_state: "ready",
      });
      const [{ instance }] = await handle.deps.extensionService.listProjectExtensionInstances(projectId);
      await expectRejection(
        createProjectExtensionLifecycle(handle.deps).uninstall({
          projectId,
          instanceId: instance!.id,
          deleteUserData: true,
        }),
      ).toThrow("provider-backed workspace");
      const toggle = async (enabled: boolean) =>
        handle.app.request(`/v1/projects/${projectId}/extensions/${instance!.id}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ enabled }),
        });
      expect((await toggle(false)).status).toBe(200);
      expect(await handle.deps.workspaceService.get(workspace.id)).toMatchObject({
        provider_state: "provider_missing",
        root_path: workspace.root_path,
        branch: workspace.branch,
      });
      expect(await resolveWorkspaceExecutionTarget(handle.deps, workspace.id)).toBeUndefined();
      expect(existsSync(join(workspace.root_path, "README.md"))).toBe(true);
      expect((await toggle(true)).status).toBe(200);
      expect(await handle.deps.workspaceService.get(workspace.id)).toMatchObject({
        provider_state: "ready",
        root_path: workspace.root_path,
        branch: workspace.branch,
      });
      await deleteProviderBackedWorkspace(handle.deps, reopened!);
      expect(existsSync(workspace.root_path)).toBe(false);
      expect(existsSync(sourceFolder)).toBe(true);
      expect(await git("branch", "--list", workspace.branch)).toBe("");
    } finally {
      await handle.close();
    }
  },
  30000,
);

for (const providerId of ["pstdio.git-workspaces.workspace-type.git", "pstdio.workspaces.workspace-type.git"]) {
  testProjectHome(
    `${providerId} remains usable for fresh and historical workspaces`,
    async ({ open, root }) => {
      const handle = await open();
      try {
        await handle.startupSettled;
        const { projectId, sourceFolder, post } = await prepareGit(handle, await realpath(root));
        await enableGitWorkspaceProvider(handle, projectId);
        const created = await post("/v1/workspaces", {
          project_id: projectId,
          provider_id: providerId,
          params: { base: "HEAD" },
        });
        expect(created.status, await created.clone().text()).toBe(201);
        const fresh = await created.json();
        expect(fresh).toMatchObject({ provider_id: "pstdio.worktree", provider_state: "ready" });
        await deleteProviderBackedWorkspace(handle.deps, fresh);

        const operationId = crypto.randomUUID();
        const legacy = await handle.deps.workspaceService.create({
          project_id: projectId,
          shorthand_base: "LEGACY",
          provider_id: providerId,
          provider_params_json: { base: "HEAD" },
          provider_state: "provisioning",
          provider_operation_id: operationId,
          provider_operation_kind: "create",
        });
        const ready = await provisionProviderWorkspace(handle.deps, {
          operationId,
          projectId,
          providerId: "pstdio.worktree",
          params: { base: "HEAD" },
          sourcePath: null,
          workspace: legacy,
        });
        expect(ready).toMatchObject({ id: legacy.id, provider_id: "pstdio.worktree", provider_state: "ready" });
        const ref = ready.provider_ref_json;
        await reconcileProviderWorkspaces(handle.deps, projectId, { workspaceId: legacy.id });
        const reopened = await handle.deps.workspaceService.get(legacy.id);
        expect(reopened).toMatchObject({
          id: legacy.id,
          root_path: ready.root_path,
          branch: ready.branch,
          provider_ref_json: ref,
          provider_state: "ready",
          provider_id: "pstdio.worktree",
        });
        expect(await resolveWorkspaceExecutionTarget(handle.deps, legacy.id)).toBeDefined();
        expect(await readFile(join(ready.root_path!, "README.md"), "utf8")).toBe("Original project\n");
        await deleteProviderBackedWorkspace(handle.deps, reopened!);
        expect(existsSync(ready.root_path!)).toBe(false);
        expect(await readFile(join(sourceFolder, "README.md"), "utf8")).toBe("Original project\n");
      } finally {
        await handle.close();
      }
    },
    30000,
  );
}
