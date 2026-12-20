import { describe, expect, mock, test } from "bun:test";
import type { WorkspaceProviderResult } from "pstdio-api-contracts/extension-kernel";
import { makeWorkspace } from "./workspace-provider.test-fixture";
import { reconcileProviderWorkspaces, retryLocalWorkspaceResolutions } from "./workspace-provider-reconciliation";

import { acceptedRemoteResult, makeDeps, readyRemoteResult } from "./workspace-provider-reconciliation.fixture";

describe("reconcileProviderWorkspaces", () => {
  test("resolves a ready remote workspace after restart", async () => {
    const resolve = mock(async () => readyRemoteResult("ready"));
    const workspace = makeWorkspace({
      execution_kind: "remote",
      provider_state: "ready",
    });
    const { deps, updateProviderProjection } = makeDeps({ resolve }, workspace);

    await reconcileProviderWorkspaces(deps, "project-1");

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(updateProviderProjection).toHaveBeenCalledWith(
      workspace.id,
      expect.objectContaining({ provider_state: "ready" }),
    );
  });

  test("retries an interrupted create with the stored operation id", async () => {
    const seen: string[] = [];
    const create = mock(async (_ctx: unknown, input: { operationId: string; params: Record<string, unknown> }) => {
      seen.push(input.operationId);
      expect(input.params).toEqual({ repository: "repo" });
      return readyRemoteResult("ready");
    });
    const workspace = makeWorkspace({
      provider_ref_json: null,
      provider_state: "provisioning",
      provider_operation_id: "op-create-1",
      provider_operation_kind: "create",
    });
    const { deps, updateProviderProjection } = makeDeps({ create }, workspace);

    await reconcileProviderWorkspaces(deps, "project-1");

    expect(seen).toEqual(["op-create-1"]);
    expect(updateProviderProjection.mock.calls.at(-1)?.[1]).toMatchObject({ provider_state: "ready" });
  });

  test("keeps reconciling an accepted create before startup session recovery", async () => {
    const create = mock(async () => ({
      ...acceptedRemoteResult(),
      providerRef: { version: 1, data: { remoteId: "remote-1" } },
    }));
    const resolve = mock(async () => readyRemoteResult("ready"));
    const workspace = makeWorkspace({
      provider_ref_json: null,
      provider_state: "provisioning",
      provider_operation_id: "op-restart-create",
      provider_operation_kind: "create",
    });
    const { deps, updateProviderProjection } = makeDeps({ create, resolve }, workspace);

    await reconcileProviderWorkspaces(deps, "project-1", { retryUntilReadyMs: 50, retryDelayMs: 1 });

    expect(create).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(updateProviderProjection.mock.calls.at(-1)?.[1]).toMatchObject({ provider_state: "ready" });
  });

  test("resolves a provisioning workspace with its stored reference", async () => {
    const resolve = mock(async (_ctx: unknown, input: { providerRef: { version: number } }) => {
      expect(input.providerRef.version).toBe(1);
      return readyRemoteResult("ready");
    });
    const workspace = makeWorkspace({ provider_state: "provisioning" });
    const { deps, updateProviderProjection } = makeDeps({ resolve }, workspace);

    await reconcileProviderWorkspaces(deps, "project-1");

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(updateProviderProjection.mock.calls.at(-1)?.[1]).toMatchObject({ provider_state: "ready" });
  });

  test("preserves the stored reference when resolve omits it", async () => {
    const resolve = mock(async () => {
      const result = readyRemoteResult("ready");
      return { ...result, providerRef: undefined };
    });
    const workspace = makeWorkspace({ provider_state: "provisioning" });
    const { deps, updateProviderProjection } = makeDeps({ resolve }, workspace);

    await reconcileProviderWorkspaces(deps, "project-1");

    expect(updateProviderProjection.mock.calls.at(-1)?.[1]).toMatchObject({
      provider_ref_json: workspace.provider_ref_json,
    });
  });

  test("does not reconcile the built-in project folder", async () => {
    const workspace = makeWorkspace({ provider_id: "pstdio.root", provider_state: "ready" });
    const { deps, updateProviderProjection } = makeDeps({}, workspace);

    await reconcileProviderWorkspaces(deps, "project-1");

    expect(updateProviderProjection).not.toHaveBeenCalled();
  });

  test("retries a failed create when the provider becomes available", async () => {
    const create = mock(async () => readyRemoteResult("ready"));
    const workspace = makeWorkspace({
      provider_ref_json: null,
      provider_state: "failed",
      provider_operation_id: "op-create-failed",
      provider_operation_kind: "create",
      provider_error_json: {
        code: "provider_create_failed",
        message: "temporary failure",
        retryable: true,
        occurred_at: "2026-08-26T00:00:00.000Z",
      },
    });
    const { deps, updateProviderProjection } = makeDeps({ create }, workspace);

    await reconcileProviderWorkspaces(deps, "project-1");

    expect(create).toHaveBeenCalledTimes(1);
    expect(updateProviderProjection.mock.calls.at(-1)?.[1]).toMatchObject({ provider_state: "ready" });
  });

  test("retries create after a missing provider becomes available", async () => {
    const create = mock(async () => readyRemoteResult("ready"));
    const workspace = makeWorkspace({
      provider_ref_json: null,
      provider_state: "provider_missing",
      provider_operation_id: "op-create-missing",
      provider_operation_kind: "create",
      provider_error_json: {
        code: "provider_unavailable",
        message: "provider not loaded",
        retryable: true,
        occurred_at: "2026-08-26T00:00:00.000Z",
      },
    });
    const { deps, updateProviderProjection } = makeDeps({ create }, workspace);

    await reconcileProviderWorkspaces(deps, "project-1");

    expect(create).toHaveBeenCalledTimes(1);
    expect(updateProviderProjection.mock.calls.at(-1)?.[1]).toMatchObject({ provider_state: "ready" });
  });
});

describe("reconcileProviderWorkspaces lifecycle operations", () => {
  test("reissues an interrupted delete and soft-deletes the row", async () => {
    const del = mock(async () => {});
    const workspace = makeWorkspace({
      provider_state: "deleting",
      provider_operation_id: "op-delete-1",
      provider_operation_kind: "delete",
    });
    const { deps, softDelete } = makeDeps({ delete: del }, workspace);

    await reconcileProviderWorkspaces(deps, "project-1");

    expect(del).toHaveBeenCalledTimes(1);
    expect(softDelete).toHaveBeenCalledWith("ws-1");
  });

  test("reissues an interrupted cancel instead of resolving over it", async () => {
    const cancel = mock(async () => readyRemoteResult("cancelled"));
    const resolve = mock(async () => readyRemoteResult("ready"));
    const workspace = makeWorkspace({
      provider_state: "provisioning",
      provider_operation_id: "op-cancel-1",
      provider_operation_kind: "cancel",
    });
    const { deps, updateProviderProjection } = makeDeps({ cancel, resolve }, workspace);

    await reconcileProviderWorkspaces(deps, "project-1");

    expect(cancel).toHaveBeenCalledTimes(1);
    expect(resolve).not.toHaveBeenCalled();
    expect(updateProviderProjection.mock.calls.at(-1)?.[1]).toMatchObject({ provider_state: "cancelled" });
  });

  test("keeps replaying the accepted create id while cancellation still has no provider reference", async () => {
    const seen: string[] = [];
    const create = mock(async (_ctx: unknown, input: { operationId: string }) => {
      seen.push(input.operationId);
      return acceptedRemoteResult();
    });
    const workspace = makeWorkspace({
      provider_ref_json: null,
      provider_state: "provisioning",
      provider_operation_id: "op-create-before-cancel",
      provider_operation_kind: "cancel",
    });
    const { deps, updateProviderProjection } = makeDeps(
      { create, cancel: async () => readyRemoteResult("cancelled") },
      workspace,
    );

    await reconcileProviderWorkspaces(deps, "project-1");
    await reconcileProviderWorkspaces(deps, "project-1");

    expect(seen).toEqual(["op-create-before-cancel", "op-create-before-cancel"]);
    expect(updateProviderProjection.mock.calls.at(-1)?.[1]).toMatchObject({
      provider_operation_id: "op-create-before-cancel",
      provider_operation_kind: "cancel",
    });
  });

  test("recovers the accepted create before running its deferred delete", async () => {
    const create = mock(async (_ctx: unknown, input: { operationId: string }) => {
      expect(input.operationId).toBe("op-create-before-delete");
      return readyRemoteResult("ready");
    });
    const seenDeleteIds: string[] = [];
    const del = mock(async (_ctx: unknown, input: { operationId: string }) => {
      seenDeleteIds.push(input.operationId);
    });
    const workspace = makeWorkspace({
      provider_ref_json: null,
      provider_state: "deleting",
      provider_operation_id: "op-create-before-delete",
      provider_operation_kind: "delete",
    });
    const { deps, softDelete } = makeDeps({ create, delete: del }, workspace);

    await reconcileProviderWorkspaces(deps, "project-1");

    expect(create).toHaveBeenCalledTimes(1);
    expect(seenDeleteIds).toHaveLength(1);
    expect(seenDeleteIds[0]).not.toBe("op-create-before-delete");
    expect(softDelete).toHaveBeenCalledWith("ws-1");
  });

  test("records a retryable failure when a provider call times out", async () => {
    const resolve = mock(() => new Promise<WorkspaceProviderResult>(() => {}));
    const workspace = makeWorkspace({ provider_state: "provisioning" });
    const { deps, updateProviderProjection } = makeDeps({ resolve }, workspace);

    await reconcileProviderWorkspaces(deps, "project-1", { providerTimeoutMs: 1 });

    expect(updateProviderProjection.mock.calls.at(-1)?.[1]).toMatchObject({
      provider_state: "failed",
      provider_operation_kind: "create",
      provider_error_json: { retryable: true },
    });
  });

  test("records a delete failure on the operation created after recovering its reference", async () => {
    const create = mock(async () => readyRemoteResult("ready"));
    const del = mock(async (_ctx: unknown, _input: { operationId: string }) => {
      throw new Error("Provider delete failed");
    });
    const { deps, getWorkspace, softDelete } = makeDeps(
      { create, delete: del },
      makeWorkspace({
        provider_ref_json: null,
        provider_state: "deleting",
        provider_operation_id: "recover-create",
        provider_operation_kind: "delete",
      }),
    );

    await reconcileProviderWorkspaces(deps, "project-1");

    const operationId = del.mock.calls[0]?.[1].operationId;
    expect(operationId).toBeString();
    expect(operationId).not.toBe("recover-create");
    expect(await getWorkspace()).toMatchObject({
      provider_operation_id: operationId,
      provider_operation_kind: "delete",
      provider_ref_json: readyRemoteResult("ready").providerRef,
      provider_error_json: { code: "provider_delete_failed", retryable: true },
    });
    expect(softDelete).not.toHaveBeenCalled();
  });
});

test("replays the defaults accepted before allocation without applying new defaults", async () => {
  const create = mock(async (_ctx: unknown, input: { params: unknown }) => {
    expect(input.params).toEqual({ image: "small" });
    return readyRemoteResult("ready");
  });
  const { deps, updateProviderProjection } = makeDeps(
    {
      params: {
        image: { type: "select", required: true, defaultValue: "large", options: [{ label: "Large", value: "large" }] },
      },
      create,
    },
    makeWorkspace({
      provider_params_json: { image: "small" },
      provider_ref_json: null,
      provider_operation_id: "create-1",
      provider_operation_kind: "create",
    }),
  );
  await reconcileProviderWorkspaces(deps, "project-1");
  expect(create).toHaveBeenCalledTimes(1);
  expect(updateProviderProjection.mock.calls.at(-1)?.[1]).toMatchObject({ provider_state: "ready" });
});

test("retains accepted operation identity when the provider rejects recovery", async () => {
  const create = mock(async () => {
    throw new Error("Backing resource unavailable");
  });
  const { deps, updateProviderProjection } = makeDeps(
    { params: {}, create },
    makeWorkspace({
      provider_params_json: { typo: true },
      provider_ref_json: null,
      provider_operation_id: "create-1",
      provider_operation_kind: "create",
    }),
  );
  await reconcileProviderWorkspaces(deps, "project-1");
  expect(create).toHaveBeenCalledTimes(1);
  expect(updateProviderProjection.mock.calls.at(-1)?.[1]).toMatchObject({
    provider_state: "failed",
    provider_operation_id: "create-1",
    provider_error_json: { retryable: true, code: "provider_create_failed" },
  });
});

test("recovery replays accepted create parameters even when current discovery removes the choice", async () => {
  const create = mock(async (_ctx: unknown, input: { params: unknown; operationId: string }) => {
    expect(input.params).toEqual({ repository: "accepted" });
    expect(input.operationId).toBe("accepted-create");
    return readyRemoteResult("ready");
  });
  const discovery = mock(async () => null);
  const { deps } = makeDeps(
    { discover: discovery, create },
    makeWorkspace({
      provider_ref_json: null,
      provider_params_json: { repository: "accepted" },
      provider_state: "provisioning",
      provider_operation_kind: "create",
      provider_operation_id: "accepted-create",
    }),
  );
  await reconcileProviderWorkspaces(deps, "project-1");
  expect(create).toHaveBeenCalledTimes(1);
  expect(discovery).not.toHaveBeenCalled();
});

test("restart reconciliation resolves ready local provider targets", async () => {
  const resolve = mock(async () => readyRemoteResult("failed"));
  const { deps } = makeDeps(
    { resolve },
    makeWorkspace({
      execution_kind: "local",
      provider_state: "ready",
      provider_operation_id: null,
      provider_operation_kind: null,
    }),
  );
  await reconcileProviderWorkspaces(deps, "project-1");
  expect(resolve).toHaveBeenCalledTimes(1);
});

test("a replayed create keeps its late reference across retirement", async () => {
  const { createProjectRuntimeExecutions, registerRuntimeAdmission, runWithSelectedRuntimeSnapshot } = await import(
    "../extensions/project-runtime-execution"
  );
  const snapshot = { project: { id: "project-1" } } as never;
  const executions = createProjectRuntimeExecutions();
  registerRuntimeAdmission(
    snapshot,
    executions,
    () => true,
    async (_extensionId, invoke) => invoke(),
  );
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const workspace = makeWorkspace({
    provider_ref_json: null,
    provider_state: "provisioning",
    provider_operation_kind: "create",
    provider_operation_id: "replay",
  });
  const result = readyRemoteResult("ready");
  const { deps, getWorkspace } = makeDeps(
    {
      create: async () => {
        started.resolve();
        await finish.promise;
        return result;
      },
    },
    workspace,
    (invoke, policy) => runWithSelectedRuntimeSnapshot(snapshot, invoke, undefined, policy),
  );
  const recovery = reconcileProviderWorkspaces(deps, "project-1");
  await started.promise;
  const resume = await executions.pauseInstallation();
  resume();
  finish.resolve();
  await recovery;
  expect(await getWorkspace()).toMatchObject({ provider_state: "ready", provider_ref_json: result.providerRef });
});

test("disabling a provider during recovery preserves the create reference without restoring readiness", async () => {
  const workspace = makeWorkspace({
    provider_ref_json: null,
    provider_state: "provisioning",
    provider_operation_kind: "create",
    provider_operation_id: "replay",
  });
  const result = readyRemoteResult("ready");
  const { deps, getWorkspace, disableProvider } = makeDeps(
    {
      create: async () => {
        disableProvider();
        return result;
      },
    },
    workspace,
  );
  await reconcileProviderWorkspaces(deps, "project-1");
  expect(await getWorkspace()).toMatchObject({
    provider_state: "provider_missing",
    provider_ref_json: result.providerRef,
    provider_operation_id: "replay",
    provider_operation_kind: "create",
  });
});

describe("local resolution after folder setup", () => {
  test.each([
    "failed",
    "provider_missing",
  ] as const)("retries an existing local reference in %s without a pending operation", async (state) => {
    let ready = false;
    const workspace = makeWorkspace({ execution_kind: "local", root_path: "/repo/agent" });
    const resolve = async () => ({
      executionKind: "local",
      state: ready ? "ready" : state,
      executionTarget: { kind: "local", rootPath: "/repo/agent" },
      error: ready ? undefined : { code: "folder_missing", message: "Folder unavailable", retryable: true },
      capabilities: { files: "write", diff: false, merge: false, rebase: false, delete: true },
    });
    const { deps, getWorkspace } = makeDeps({ resolve }, workspace);
    await reconcileProviderWorkspaces(deps, workspace.project_id);
    expect(await getWorkspace()).toMatchObject({ provider_state: state, provider_operation_kind: null });

    ready = true;
    expect(await retryLocalWorkspaceResolutions(deps, workspace.project_id)).toEqual([workspace.id]);
    expect(await getWorkspace()).toMatchObject({ provider_state: "ready", provider_error_json: null });
    expect(await retryLocalWorkspaceResolutions(deps, workspace.project_id)).toEqual([]);
  });

  test("does not replay a pending deletion when the provider becomes available", async () => {
    const remove = mock(async () => {});
    const workspace = makeWorkspace({
      execution_kind: "local",
      provider_state: "provider_missing",
      provider_operation_kind: "delete",
      provider_operation_id: "delete-1",
      provider_error_json: { retryable: true },
    });
    const { deps } = makeDeps({ delete: remove }, workspace);
    await retryLocalWorkspaceResolutions(deps, workspace.project_id);
    expect(remove).not.toHaveBeenCalled();
  });
});
