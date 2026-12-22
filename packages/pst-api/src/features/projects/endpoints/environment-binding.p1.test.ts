import { expect } from "bun:test";
import { mkdir, realpath } from "node:fs/promises";
import { join } from "node:path";
import { bindFolder } from "./project-owner.fixture";
import { peer, testProjectOwner } from "./project-peer.fixture";

const json = (body: unknown) => ({
  method: "PUT",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

testProjectOwner(
  "two runtime owners bind the same workbench to independent folders and keep local projects",
  async (first, root) => {
    const workbenchId = crypto.randomUUID();
    const bindings = [
      await bindFolder(first, join(root, "first"), workbenchId),
      await peer(root, { kind: "bind", path: join(root, "second"), projectId: workbenchId }),
    ];
    for (const { environmentId, path, binding, config, retained, created, retried, workspaceId } of bindings) {
      expect(created).toBe(201);
      expect(binding).toMatchObject({
        environmentId,
        workbenchId,
        workspace: { project_id: workbenchId, root_path: path },
      });
      expect(config).toMatchObject({ project_id: workbenchId, workspace_id: binding.workspace.id });
      expect(retained).toMatchObject({ name: "Local only" });
      expect(retried).toBe(200);
      expect(workspaceId).toBe(binding.workspace.id);
    }
    expect(bindings[0].environmentId).not.toBe(bindings[1].environmentId);
    expect(bindings[0].workspaceId).not.toBe(bindings[1].workspaceId);
    expect(await first.deps.workspaceService.get(bindings[1].workspaceId)).toBeNull();
  },
);

testProjectOwner(
  "binding rejects a different environment without creating a workbench or folder",
  async (first, root) => {
    const workbenchId = crypto.randomUUID();
    const response = await first.app.request(
      `/v1/projects/${workbenchId}/environment-binding`,
      json({
        environmentId: "another-environment",
        name: "Wrong target",
        initial_workspace: { provider_id: "pstdio.root", params: { path: join(root, "wrong") } },
      }),
    );
    expect(response.status).toBe(409);
    expect(await first.deps.projectService.get(workbenchId)).toBeNull();
  },
);

testProjectOwner("explicit targets never substitute the default workspace or a different workbench", async (first) => {
  const identity = await (await first.app.request("/v1/environment")).json();
  const project = await first.deps.projectService.create({ name: "Target owner" });
  const workspace = await first.deps.workspaceService.ensureDefault({ project_id: project.id, name: "Default" });
  const target = { environmentId: identity.environmentId, workbenchId: project.id, workspaceId: workspace.id };
  const resolve = (input: unknown) =>
    first.app.request("/v1/environment/resolve-target", { ...json(input), method: "POST" });
  expect((await resolve(target)).status).toBe(200);
  expect((await resolve({ ...target, environmentId: "other" })).status).toBe(409);
  expect((await resolve({ ...target, workbenchId: "other" })).status).toBe(404);
  expect((await resolve({ ...target, workspaceId: "missing" })).status).toBe(404);
});

testProjectOwner(
  "binding preserves an existing workbench's folder and rejects caller-supplied account authority",
  async (first, root) => {
    const identity = await (await first.app.request("/v1/environment")).json();
    const project = await first.deps.projectService.create({ name: "Existing owner" });
    const ownedPath = join(root, "owned");
    await mkdir(ownedPath);
    const bound = await first.app.request(
      `/v1/projects/${project.id}/environment-binding`,
      json({
        ...identity,
        name: project.name,
        initial_workspace: { provider_id: "pstdio.root", params: { path: ownedPath } },
      }),
    );
    expect(bound.status).toBe(201);
    const original = await first.deps.workspaceService.getDefault(project!.id);
    const path = join(root, "replacement");
    await mkdir(path);
    const body = { ...identity, name: "Replaced", initial_workspace: { provider_id: "pstdio.root", params: { path } } };
    expect((await first.app.request(`/v1/projects/${project!.id}/environment-binding`, json(body))).status).toBe(409);
    expect(await first.deps.workspaceService.getDefault(project!.id)).toEqual(original);
    expect(
      (
        await first.app.request(
          `/v1/projects/${crypto.randomUUID()}/environment-binding`,
          json({ ...body, accountId: "untrusted" }),
        )
      ).status,
    ).toBe(400);
  },
);

testProjectOwner(
  "binding attaches an existing empty default workspace without replacing its identity",
  async (first, root) => {
    const identity = await (await first.app.request("/v1/environment")).json();
    const project = await first.deps.projectService.create({ name: "Unbound" });
    const placeholder = await first.deps.workspaceService.ensureDefault({ project_id: project.id, name: "Default" });
    const path = join(root, "unbound");
    await mkdir(path);
    const response = await first.app.request(
      `/v1/projects/${project.id}/environment-binding`,
      json({ ...identity, name: project.name, initial_workspace: { provider_id: "pstdio.root", params: { path } } }),
    );
    expect(response.status).toBe(201);
    expect((await response.json()).workspace).toMatchObject({ id: placeholder.id, root_path: await realpath(path) });
  },
);
