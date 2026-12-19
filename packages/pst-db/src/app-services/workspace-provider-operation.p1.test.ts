import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createSqliteProjectsAppService as createProjectsDBService } from "./projects";
import { createDb } from "./sqlite-app.fixture";
import { createSqliteWorkspaceLocalService as createWorkspacesDBService } from "./workspaces-local";

let close: () => Promise<void>;
let workspacesService: ReturnType<typeof createWorkspacesDBService>;
let projectId: string;

beforeEach(async () => {
  const result = await createDb({ path: ":memory:" });
  close = result.close;
  const projectsService = createProjectsDBService(result.db);
  projectId = (await projectsService.create({ name: "prompt-studio" })).id;
  workspacesService = createWorkspacesDBService(result.db);
});

afterEach(async () => {
  try {
    await close?.();
  } finally {
    // Hooks recreate these owners; release closed engines between cases and files.
    close = undefined!;
    workspacesService = undefined!;
  }
});

describe("workspace provider operations", () => {
  test("reconciliation only updates the lifecycle state it observed", async () => {
    const workspace = await workspacesService.createStandalone({
      project_id: projectId,
      provider_id: "example.git",
      provider_state: "ready",
      root_path: "/owned/workspace",
    });
    const observed = {
      operationId: null,
      operationKind: null,
      expectedState: "ready" as const,
      patch: { provider_state: "ready" as const, root_path: "/owned/workspace" },
    };
    expect(await workspacesService.updateProviderOperationProjection(workspace.id, observed)).not.toBeNull();
    const pending = await workspacesService.beginProviderOperation(workspace.id, {
      operationId: "remove-backing",
      kind: "cancel",
      state: "provisioning",
    });
    expect(await workspacesService.updateProviderOperationProjection(workspace.id, observed)).toBeNull();
    await workspacesService.updateProviderOperationProjection(workspace.id, {
      operationId: pending!.provider_operation_id,
      operationKind: "cancel",
      expectedState: "provisioning",
      patch: {
        provider_state: "cancelled",
        root_path: null,
        branch: null,
        provider_operation_id: null,
        provider_operation_kind: null,
      },
    });
    expect(await workspacesService.updateProviderOperationProjection(workspace.id, observed)).toBeNull();
    expect(await workspacesService.get(workspace.id)).toMatchObject({ provider_state: "cancelled", root_path: null });
  });

  test.each([
    { provider_ref_json: { version: 1 as const, data: { remoteId: "recovered" } } },
    { provider_state: "ready" as const },
    { execution_kind: "local" as const },
    { root_path: "/recovered/path" },
  ])("forget atomically rejects changed eligibility: %j", async (recovered) => {
    const workspace = await workspacesService.createStandalone({ project_id: projectId, provider_id: "nope" });
    await workspacesService.updateProviderProjection(workspace.id, {
      provider_state: "provider_missing",
      execution_kind: "remote",
      ...recovered,
    });
    const before = await workspacesService.get(workspace.id);

    expect(await workspacesService.softDelete(workspace.id, { forget: true })).toBeNull();
    expect(await workspacesService.get(workspace.id)).toEqual(before);
  });

  test("forget atomically removes an eligible orphan", async () => {
    const workspace = await workspacesService.createStandalone({ project_id: projectId, provider_id: "nope" });
    await workspacesService.updateProviderProjection(workspace.id, {
      provider_state: "provider_missing",
      execution_kind: "remote",
    });

    expect(await workspacesService.softDelete(workspace.id, { forget: true })).not.toBeNull();
    expect((await workspacesService.get(workspace.id))?.deleted_at).toBeTruthy();
  });

  test("rejects stale recovery writes after a workspace is forgotten", async () => {
    const workspace = await workspacesService.createStandalone({
      project_id: projectId,
      provider_id: "example.remote",
      provider_state: "provider_missing",
      provider_operation_id: "recover-create",
      provider_operation_kind: "delete",
    });
    await workspacesService.softDelete(workspace.id);
    const deleted = await workspacesService.get(workspace.id);

    const updated = await workspacesService.updateProviderOperationProjection(workspace.id, {
      operationId: "recover-create",
      operationKind: "delete",
      patch: { provider_params_json: { recovered: true } },
    });

    expect(updated).toBeNull();
    expect(await workspacesService.get(workspace.id)).toEqual(deleted);
  });

  test("atomically replaces a referenced pending create with a cleanup operation", async () => {
    const ws = await workspacesService.create({
      project_id: projectId,
      shorthand_base: "PS-1",
      provider_id: "example.remote",
      provider_state: "provisioning",
      provider_operation_id: "op-create",
      provider_operation_kind: "create",
    });
    await workspacesService.updateProviderProjection(ws.id, {
      provider_state: "provisioning",
      execution_kind: "remote",
      provider_ref_json: { version: 1, data: { remoteId: "remote-1" } },
      provider_capabilities_json: ws.provider_capabilities_json,
    });

    const pending = await workspacesService.beginProviderOperation(ws.id, {
      operationId: "op-cancel",
      kind: "cancel",
      state: "provisioning",
    });

    expect(pending).toMatchObject({ provider_operation_id: "op-cancel", provider_operation_kind: "cancel" });
  });

  test("rejects a create projection after a lifecycle operation takes ownership", async () => {
    const ws = await workspacesService.create({
      project_id: projectId,
      shorthand_base: "PS-1",
      provider_id: "example.remote",
      provider_state: "provisioning",
      provider_operation_id: "op-create",
      provider_operation_kind: "create",
    });
    await workspacesService.beginProviderOperation(ws.id, {
      operationId: "op-delete",
      kind: "delete",
      state: "deleting",
    });

    const updated = await workspacesService.updateProviderOperationProjection(ws.id, {
      operationId: "op-create",
      operationKind: "create",
      patch: {
        provider_state: "ready",
        execution_kind: "remote",
        provider_operation_id: null,
        provider_operation_kind: null,
        provider_capabilities_json: ws.provider_capabilities_json,
      },
    });

    expect(updated).toBeNull();
    expect(await workspacesService.get(ws.id)).toMatchObject({
      provider_state: "deleting",
      provider_operation_id: "op-create",
      provider_operation_kind: "delete",
    });
  });
});

test("attaching an initial provider cannot replace an active remote creation", async () => {
  const workspace = await workspacesService.createDefault({ project_id: projectId, name: "Default" });
  const first = await workspacesService.attachInitialProvider(workspace.id, {
    provider_id: "example.remote",
    provider_params_json: {},
    provider_operation_id: "first",
  });
  expect(first?.provider_operation_id).toBe("first");
  const second = await workspacesService.attachInitialProvider(workspace.id, {
    provider_id: "example.other",
    provider_params_json: {},
    provider_operation_id: "second",
  });
  expect(second).toBeNull();
  expect((await workspacesService.get(workspace.id))?.provider_operation_id).toBe("first");
});
