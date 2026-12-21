import { describe, expect } from "bun:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { enableGitWorkspaceProvider } from "../../test-utils/git-workspace-provider.fixture";
import { testProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";
import { createWorkspacesApi } from "../extensions/command-environment/workspaces";
import { runWorkspaceProvisioning } from "./provision-coordinator";
import { resolveWorkspaceExecutionTarget } from "./workspace-provider-execution-target";

const createFixture = async (name: string, root: string, handle: EndpointApp) => {
  const repoPath = join(root, name);
  mkdirSync(repoPath);
  const git = (...args: string[]) => execFileSync("git", args, { cwd: repoPath, stdio: "pipe" });
  git("init", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  writeFileSync(join(repoPath, "README.md"), "workspace setup\n");
  git("add", "README.md");
  git("commit", "-m", "Initial commit");

  const projectResponse = await handle.app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, initial_workspace: { provider_id: "pstdio.root", params: { path: repoPath } } }),
  });
  expect(projectResponse.status).toBe(201);
  const project = (await projectResponse.json()) as { id: string };
  await enableGitWorkspaceProvider(handle, project.id);
  const configPath = join(repoPath, ".pstdio", "config.json");
  const config = readFileSync(configPath, "utf8");
  writeFileSync(configPath, "{ invalid config");
  git("add", "--force", ".pstdio/config.json");
  git("commit", "-m", "Record invalid historical workspace config");
  writeFileSync(configPath, config);
  return { projectId: project.id, repoPath };
};

describe("local provider creation setup failures", () => {
  for (const entryPoint of ["http", "extension"] as const) {
    testProjectHome(
      `${entryPoint} reports config failure and preserves the workspace for retry`,
      async ({ open, root }) => {
        const handle = await open();
        try {
          await handle.startupSettled;
          const fixture = await createFixture(`setup-${entryPoint}`, root, handle);
          let response: Response | undefined;
          let failure: unknown;
          if (entryPoint === "http") {
            response = await handle.app.request("/v1/workspaces", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                project_id: fixture.projectId,
                provider_id: "pstdio.worktree",
                shorthand_base: "HTTP",
              }),
            });
          } else {
            const workspaces = createWorkspacesApi(
              handle.deps,
              { projectId: fixture.projectId },
              { runWorkspaceProvisioning },
            );
            try {
              await workspaces.create({ provider_id: "pstdio.worktree", shorthand_base: "EXTENSION" });
            } catch (error) {
              failure = error;
            }
          }

          const workspaces = await handle.deps.workspaceService.list(fixture.projectId);
          const created = workspaces.filter((workspace) => !workspace.is_default);
          expect(created).toHaveLength(1);
          const workspace = created[0]!;
          expect(workspace).toMatchObject({
            provider_state: "ready",
            execution_kind: "local",
            initializing: false,
            provider_error_json: null,
          });
          expect(typeof workspace.setup_error).toBe("string");
          expect(workspace.setup_error).not.toBeEmpty();
          expect(existsSync(workspace.root_path!)).toBe(true);
          expect(await resolveWorkspaceExecutionTarget(handle.deps, workspace.id)).toBeUndefined();

          if (response) {
            expect(response.status).toBe(500);
            const body = await response.json();
            expect(body.code).toBe("internal_server_error");
            expect(body.error).toContain(workspace.id);
            expect(body.error).toContain(workspace.setup_error);
          } else {
            expect(failure).toBeInstanceOf(Error);
            expect((failure as Error).message).toContain(workspace.id);
            expect((failure as Error).message).toContain(workspace.setup_error!);
          }

          writeFileSync(
            join(workspace.root_path!, ".pstdio", "config.json"),
            JSON.stringify({ project_id: fixture.projectId, workspace_id: workspace.id }),
          );
          const recovered = await runWorkspaceProvisioning(handle.deps, {
            projectId: fixture.projectId,
            workspace,
            repoPath: fixture.repoPath,
          });
          expect(recovered).toMatchObject({
            id: workspace.id,
            root_path: workspace.root_path,
            provider_ref_json: workspace.provider_ref_json,
            provider_state: "ready",
            initializing: false,
            setup_error: null,
          });
          expect(await resolveWorkspaceExecutionTarget(handle.deps, workspace.id)).toMatchObject({
            root: workspace.root_path,
          });
          expect(await handle.deps.workspaceService.list(fixture.projectId)).toHaveLength(workspaces.length);
          expect(JSON.parse(readFileSync(join(workspace.root_path!, ".pstdio", "config.json"), "utf8"))).toMatchObject({
            workspace_id: workspace.id,
          });
        } finally {
          await handle.close();
        }
      },
      30000,
    );
  }
});
