import { expect } from "bun:test";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { OpenAPIHono } from "@hono/zod-openapi";
import type { WorkspaceTypeProvider } from "pst-api-contracts/extension-kernel";
import { testProjectHome } from "../../../test-utils/test-project-home";
import type { EndpointApp } from "../../../test-utils/test-with-app";
import type { AppBindings } from "../../../types";
import { remoteWorkspaceCapabilities } from "../../workspaces/workspace-provider.test-fixture";
import { createProjectRoutes } from "../routes";

const retryTest = (title: string, run: (handle: EndpointApp, root: string) => Promise<void>) =>
  testProjectHome(title, async ({ open, root }) => {
    const handle = await open();
    try {
      await handle.startupSettled;
      await run(handle, root);
    } finally {
      await handle.close();
    }
  });

for (const initiallyAvailable of [true, false])
  retryTest(
    `retries remote project setup while preserving provider ownership (available during provisioning: ${initiallyAvailable})`,
    async (handle, root) => {
      const source = join(root, "default-extension");
      await mkdir(source);
      await writeFile(
        join(source, "package.json"),
        JSON.stringify({
          name: "retry-fixture",
          publisher: "example",
          version: "1.0.0",
          main: "./extension.ts",
          engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
        }),
      );
      await writeFile(join(source, "extension.ts"), 'import "./missing-dependency.ts"; export default {};');
      process.env.PSTDIO_DEFAULT_EXTENSIONS = JSON.stringify([
        { source, installName: "retry-fixture", skipInstall: true },
      ]);
      let available = initiallyAvailable;
      const creations: string[] = [];
      const reference = { version: 1, data: { remoteId: "remote-1" } };
      const ready = {
        state: "ready" as const,
        executionKind: "remote" as const,
        providerRef: reference,
        capabilities: remoteWorkspaceCapabilities,
      };
      const provider: WorkspaceTypeProvider = {
        id: "remote",
        ref: { kind: "workspace-type", id: "remote" },
        label: "Remote",
        params: { image: { type: "text" } },
        create: (_ctx, input) => {
          creations.push(input.operationId);
          return ready;
        },
        resolve: () => ready,
      };
      const app = new OpenAPIHono<AppBindings>();
      const deps = {
        ...handle.deps,
        workspaceProviderRuntime: {
          // The provider can disappear after parameter validation accepts the request.
          find: async (_deps: unknown, input: { workspaceId?: string }) =>
            !input.workspaceId || available ? { context: {} as never, provider } : undefined,
        },
      };
      app.route("/v1", createProjectRoutes(deps));
      const response = await app.request("/v1/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ initial_workspace: { provider_id: "example.remote", params: { image: "documents" } } }),
      });
      expect(response.status).toBe(201);
      const project = await response.json();
      const failed = await handle.deps.workspaceService.getDefault(project.id);
      expect(failed?.setup_error).toContain("missing-dependency");
      expect(failed).toMatchObject({
        provider_id: "example.remote",
        provider_params_json: { image: "documents" },
        provider_state: initiallyAvailable ? "ready" : "provider_missing",
      });
      expect(creations).toHaveLength(initiallyAvailable ? 1 : 0);
      const stillFailed = await app.request(`/v1/projects/${project.id}/retry-setup`, { method: "POST" });
      expect(stillFailed.status).toBe(200);
      expect((await stillFailed.json()).setup_error).toContain("missing-dependency");
      await writeFile(join(source, "extension.ts"), "export default {};");
      available = true;
      const retried = await app.request(`/v1/projects/${project.id}/retry-setup`, { method: "POST" });
      expect(retried.status).toBe(200);
      expect(await retried.json()).toMatchObject({
        id: failed!.id,
        project_id: project.id,
        root_path: null,
        provider_ref_json: reference,
        provider_state: "ready",
        initializing: false,
        setup_error: null,
      });
      expect(creations).toHaveLength(1);
      if (!initiallyAvailable) expect(creations[0]).toBe(failed!.provider_operation_id!);
      expect(await handle.deps.projectService.list()).toHaveLength(1);
    },
  );

retryTest("rejects an unavailable initial provider before accepting a project", async (handle) => {
  const app = new OpenAPIHono<AppBindings>();
  const deps = {
    ...handle.deps,
    workspaceProviderRuntime: { find: async () => undefined },
  };
  app.route("/v1", createProjectRoutes(deps));
  const response = await app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ initial_workspace: { provider_id: "example.remote", params: { image: "documents" } } }),
  });
  expect(response.status).toBe(400);
  expect(await response.json()).toEqual({ error: "Workspace provider is unavailable: example.remote" });
  expect(await handle.deps.projectService.list()).toEqual([]);
});

retryTest("retry requires an existing project and attached initial workspace", async (handle) => {
  const missing = await handle.app.request("/v1/projects/missing/retry-setup", { method: "POST" });
  expect(missing.status).toBe(404);
  const project = await handle.deps.projectService.create({ name: "Unattached" });
  const response = await handle.app.request(`/v1/projects/${project.id}/retry-setup`, { method: "POST" });
  expect(response.status).toBe(409);
});

retryTest("overlapping project setup retries leave the folder ready after the first repair", async (handle, root) => {
  const folder = join(root, "project");
  await mkdir(folder);
  const created = await handle.app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ initial_workspace: { provider_id: "pstdio.root", params: { path: folder } } }),
  });
  expect(created.status).toBe(201);
  const project = await created.json();
  const home = (await handle.deps.workspaceService.getDefault(project.id))!;
  await handle.deps.workspaceService.setSetupError(home.id, "Previous setup failure");

  const initializing = [false];
  const unsubscribe = handle.deps.eventBus.subscribe((event) => {
    if (event.table !== "workspaces") return;
    const row = event.data as { id?: string; initializing?: boolean };
    if (row.id === home.id && typeof row.initializing === "boolean" && row.initializing !== initializing.at(-1))
      initializing.push(row.initializing);
  });
  const retry = () => handle.app.request(`/v1/projects/${project.id}/retry-setup`, { method: "POST" });
  try {
    const responses = await Promise.all([retry(), retry(), retry()]);
    responses.push(await retry());
    for (const response of responses) {
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        id: home.id,
        provider_state: "ready",
        initializing: false,
        setup_error: null,
      });
    }
    expect(initializing).toEqual([false, true, false]);
  } finally {
    unsubscribe();
  }
});

retryTest("project setup retry leaves other pending workspaces untouched", async (handle) => {
  const project = await handle.deps.projectService.create({ name: "Remote recovery" });
  const home = await handle.deps.workspaceService.ensureDefault({
    project_id: project.id,
    name: "Default",
    provider_id: "example.remote",
  });
  const sibling = await handle.deps.workspaceService.createStandalone({
    project_id: project.id,
    provider_id: "example.remote",
  });
  for (const workspace of [home, sibling]) {
    await handle.deps.workspaceService.updateProviderProjection(workspace.id, {
      execution_kind: "remote",
      provider_state: workspace.id === home.id ? "ready" : "provisioning",
      provider_capabilities_json: remoteWorkspaceCapabilities,
      provider_ref_json: { version: 1, data: { remoteId: workspace.id } },
    });
  }
  await handle.deps.workspaceService.setSetupError(home.id, "Previous extension setup failure");
  const resolved: string[] = [];
  const provider: WorkspaceTypeProvider = {
    id: "remote",
    ref: { kind: "workspace-type", id: "remote" },
    label: "Remote",
    params: { image: { type: "text" } },
    create: () => {
      throw new Error("Existing workspaces must keep their provider references");
    },
    resolve: (_context, input) => {
      resolved.push(input.workspaceId);
      return {
        state: "ready",
        executionKind: "remote",
        providerRef: input.providerRef,
        capabilities: remoteWorkspaceCapabilities,
      };
    },
  };
  const app = new OpenAPIHono<AppBindings>();
  const deps = {
    ...handle.deps,
    workspaceProviderRuntime: { find: async () => ({ context: {} as never, provider }) },
  };
  app.route("/v1", createProjectRoutes(deps));
  const response = await app.request(`/v1/projects/${project.id}/retry-setup`, { method: "POST" });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ id: home.id, provider_state: "ready", setup_error: null });
  expect(resolved).toEqual([home.id]);
  expect(await handle.deps.workspaceService.get(sibling.id)).toMatchObject({ provider_state: "provisioning" });
});

for (const hasReference of [true, false])
  retryTest(
    `waits for remote retry readiness using the stored reference (present: ${hasReference})`,
    async (handle) => {
      const project = await handle.deps.projectService.create({ name: "Remote recovery" });
      const reference = { version: 1, data: { remoteId: "remote-1" } };
      const workspace = await handle.deps.workspaceService.ensureDefault({
        project_id: project.id,
        name: "Remote",
        provider_id: "example.remote",
        provider_params_json: { image: "documents" },
        provider_state: "provider_missing",
        provider_operation_id: "original-create",
        provider_operation_kind: "create",
      });
      await handle.deps.workspaceService.updateProviderProjection(workspace.id, {
        execution_kind: "remote",
        provider_state: "provider_missing",
        provider_capabilities_json: remoteWorkspaceCapabilities,
        provider_ref_json: hasReference ? reference : null,
      });
      await handle.deps.workspaceService.setSetupError(workspace.id, "Previous extension setup failure");
      const creations: string[] = [];
      const resolutions: unknown[] = [];
      const pending = {
        state: "provisioning" as const,
        executionKind: "remote" as const,
        providerRef: reference,
        capabilities: remoteWorkspaceCapabilities,
      };
      const provider: WorkspaceTypeProvider = {
        id: "remote",
        ref: { kind: "workspace-type", id: "remote" },
        label: "Remote",
        params: { image: { type: "text" } },
        create: (_ctx, input) => {
          creations.push(input.operationId);
          expect(input.workspaceId).toBe(workspace.id);
          expect(input.params).toEqual({ image: "documents" });
          return pending;
        },
        resolve: (_ctx, input) => {
          resolutions.push(input.providerRef);
          return { ...pending, state: resolutions.length > 1 ? "ready" : "provisioning" };
        },
      };
      const app = new OpenAPIHono<AppBindings>();
      const deps = {
        ...handle.deps,
        workspaceProviderRuntime: { find: async () => ({ context: {} as never, provider }) },
      };
      app.route("/v1", createProjectRoutes(deps));

      const response = await app.request(`/v1/projects/${project.id}/retry-setup`, { method: "POST" });
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        id: workspace.id,
        project_id: project.id,
        root_path: null,
        provider_state: "ready",
        provider_ref_json: reference,
        provider_operation_id: null,
        initializing: false,
        setup_error: null,
      });
      expect(creations).toEqual(hasReference ? [] : ["original-create"]);
      expect(resolutions).toEqual([reference, reference]);
    },
  );
