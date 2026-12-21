import { describe, expect, test } from "bun:test";
import { execSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { describeProjectApp } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import { createGitRepo, openGitProject } from "../../../test-utils/workspace-endpoints.fixture";
import type { AppBindings } from "../../../types";
import {
  createTestHarnessRecord,
  createTestHarnessRegistry,
  testHarnessId,
} from "../../harnesses/test-harness-registry";
import { createWorkspaceRoutes } from "../routes";

describeProjectApp("delete-workspace", (setup) => {
  let app: OpenAPIHono<AppBindings>;
  let appHandle: EndpointApp;
  let tempRoot: string;
  let projectId: string;
  const createWorkspaceAttempt = async (repoRoot: string) => {
    projectId = await openGitProject(appHandle, repoRoot);
    const workspaceRes = await app.request("/v1/workspaces", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ project_id: projectId, provider_id: "pstdio.worktree" }),
    });
    expect(workspaceRes.status).toBe(201);
    const workspace = (await workspaceRes.json()) as { id: string; branch: string | null; root_path: string | null };
    return { workspace };
  };

  setup(
    async (handle, root) => {
      appHandle = handle;
      tempRoot = root;
      app = appHandle.app;

      const projectRes = await app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(folderProjectInput({ name: "delete-workspace-project" })),
      });
      const project = await projectRes.json();
      expect(projectRes.status).toBe(201);
      projectId = project.id;
    },
    () => ({ harnessRegistry: createTestHarnessRegistry([createTestHarnessRecord("echo")]) }),
  );

  describe("DELETE /v1/workspaces/:id", () => {
    test("soft-deletes workspace and removes worktree directory", async () => {
      const repoRoot = createGitRepo(tempRoot, "delete-workspace-repo");
      const attempt = await createWorkspaceAttempt(repoRoot);
      const { workspace } = attempt;

      expect(workspace.root_path).not.toBeNull();
      expect(existsSync(workspace.root_path!)).toBe(true);

      const res = await app.request(`/v1/workspaces/${workspace.id}`, {
        method: "DELETE",
      });

      expect(res.status).toBe(200);
      expect(existsSync(workspace.root_path!)).toBe(false);

      const branchOutput = execSync(`git branch --list ${workspace.branch}`, {
        cwd: repoRoot,
        encoding: "utf8",
      }).trim();
      expect(branchOutput).toBe("");
    });

    test("refuses to delete the default workspace", async () => {
      const repoRoot = createGitRepo(tempRoot, "delete-default-repo");
      await createWorkspaceAttempt(repoRoot);

      const defaultWorkspace = await appHandle.deps.workspaceService.getDefault(projectId);
      expect(defaultWorkspace).not.toBeNull();

      const res = await app.request(`/v1/workspaces/${defaultWorkspace!.id}`, { method: "DELETE" });

      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "Default workspace cannot be deleted." });

      const stillPresent = await appHandle.deps.workspaceService.getDefault(projectId);
      expect(stillPresent!.id).toBe(defaultWorkspace!.id);
    });
  });

  test("deletes a managed folder that git no longer lists as a worktree", async () => {
    const repoRoot = createGitRepo(tempRoot, "unregistered-worktree");
    const { workspace } = await createWorkspaceAttempt(repoRoot);
    execSync(`git worktree remove "${workspace.root_path}" --force`, { cwd: repoRoot, stdio: "pipe" });
    mkdirSync(join(workspace.root_path!, ".agents"), { recursive: true });
    const response = await app.request(`/v1/workspaces/${workspace.id}`, { method: "DELETE" });
    expect(response.status).toBe(200);
    expect(existsSync(workspace.root_path!)).toBe(false);
    expect(execSync(`git branch --list ${workspace.branch}`, { cwd: repoRoot, encoding: "utf8" }).trim()).toBe("");
    expect((await appHandle.deps.workspaceService.get(workspace.id))?.deleted_at).toBeTruthy();
  });
  test("archives all sessions within the workspace", async () => {
    const repoRoot = createGitRepo(tempRoot, "archive-sessions-repo");
    const attempt = await createWorkspaceAttempt(repoRoot);
    const { workspace } = attempt;

    // Create a session linked to the workspace
    const sessionRes = await app.request("/v1/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        project_id: projectId,
        title: "test session",
        prompt: "hello",
        agent: testHarnessId("echo"),
        workspace_id: workspace.id,
      }),
    });
    expect(sessionRes.status).toBe(201);
    const session = await sessionRes.json();
    expect(session.archived).toBe(false);

    // Archive the workspace
    const res = await app.request(`/v1/workspaces/${workspace.id}`, { method: "DELETE" });
    expect(res.status).toBe(200);

    // Verify the session is now archived
    const updatedSessionRes = await app.request(`/v1/sessions/${session.id}`);
    const updatedSession = await updatedSessionRes.json();
    expect(updatedSession.archived).toBe(true);
  });

  const createMissingProviderWorkspace = async (overrides = {}) => {
    const workspace = await appHandle.deps.workspaceService.createStandalone({
      project_id: projectId,
      provider_id: "nope",
    });
    return (await appHandle.deps.workspaceService.updateProviderProjection(workspace.id, {
      provider_state: "provider_missing",
      execution_kind: "remote",
      provider_operation_id: "lost-create-response",
      provider_operation_kind: "delete",
      ...overrides,
    }))!;
  };

  test("explicitly forgets a missing-provider record without a backing reference", async () => {
    const workspace = await createMissingProviderWorkspace();
    const response = await app.request(`/v1/workspaces/${workspace.id}?forget=true`, { method: "DELETE" });

    expect(response.status).toBe(200);
    expect((await appHandle.deps.workspaceService.get(workspace.id))?.deleted_at).toBeTruthy();
    expect(await appHandle.deps.workspaceService.list(projectId)).not.toContainEqual(
      expect.objectContaining({ id: workspace.id }),
    );
  });

  test("rejected forget leaves active and completed sessions untouched when recovery wins", async () => {
    const workspace = await createMissingProviderWorkspace();
    let cancelled = 0;
    let archived = 0;
    const recovering = new OpenAPIHono<AppBindings>();
    recovering.route(
      "/v1",
      createWorkspaceRoutes({
        ...appHandle.deps,
        workspaceSessionService: {
          ...appHandle.deps.workspaceSessionService,
          listByWorkspace: async () => {
            await appHandle.deps.workspaceService.updateProviderProjection(workspace.id, {
              provider_ref_json: { version: 1, data: { remoteId: "recovered-before-delete" } },
            });
            return [
              { id: "active-session", status: "in_progress", archived: false },
              { id: "completed-session", status: "completed", archived: false },
            ] as never;
          },
        },
        sessionService: {
          ...appHandle.deps.sessionService,
          cancel: async () => {
            cancelled++;
            return null;
          },
          archive: async () => {
            archived++;
            return null;
          },
        },
      }),
    );

    const response = await recovering.request(`/v1/workspaces/${workspace.id}?forget=true`, { method: "DELETE" });

    expect(response.status).toBe(409);
    expect(cancelled).toBe(0);
    expect(archived).toBe(0);
    expect(await appHandle.deps.workspaceService.get(workspace.id)).toMatchObject({
      deleted_at: null,
      provider_ref_json: { version: 1, data: { remoteId: "recovered-before-delete" } },
    });
  });

  test.each([
    undefined,
    "false",
  ])("normal deletion preserves unresolved remote recovery with forget=%s", async (forget) => {
    const workspace = await createMissingProviderWorkspace();
    const query = forget === undefined ? "" : `?forget=${forget}`;
    const response = await app.request(`/v1/workspaces/${workspace.id}${query}`, { method: "DELETE" });

    expect(response.status).toBe(409);
    expect(await appHandle.deps.workspaceService.get(workspace.id)).toMatchObject({
      deleted_at: null,
      provider_operation_id: "lost-create-response",
      provider_operation_kind: "delete",
    });
  });

  test.each([
    { provider_ref_json: { version: 1, data: { remoteId: "known-resource" } } },
    { execution_kind: "local" },
    { provider_state: "provisioning", provider_operation_kind: "create" },
    { root_path: "/chosen/folder" },
  ])("refuses to forget a workspace with protected backing or lifecycle state: %j", async (overrides) => {
    const workspace = await createMissingProviderWorkspace(overrides);
    const response = await app.request(`/v1/workspaces/${workspace.id}?forget=true`, { method: "DELETE" });

    expect(response.status).toBe(409);
    expect((await appHandle.deps.workspaceService.get(workspace.id))?.deleted_at).toBeNull();
  });

  test("cannot forget the default workspace", async () => {
    const workspace = (await appHandle.deps.workspaceService.getDefault(projectId))!;
    const response = await app.request(`/v1/workspaces/${workspace.id}?forget=true`, { method: "DELETE" });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Default workspace cannot be deleted." });
    expect((await appHandle.deps.workspaceService.get(workspace.id))?.deleted_at).toBeNull();
  });
});
