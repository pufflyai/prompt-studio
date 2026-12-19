import { describe, expect, mock, test } from "bun:test";
import type { JsonObject, WorkspaceProviderResult } from "pstdio-api-contracts/extension-kernel";
import { createWorkspaceMaintenance } from "../../services/workspace-maintenance";
import { makeWorkspace, remoteWorkspaceCapabilities } from "./workspace-provider.test-fixture";
import type { WorkspaceRecord } from "./workspace-provider-projection";
import { reconcileProviderWorkspaces } from "./workspace-provider-reconciliation";
import { createProviderBackedWorkspace, normalizeResult } from "./workspace-provider-service";

const makeCreateDeps = (provider: Record<string, unknown>) => {
  let currentProvider = provider;
  let available = true;
  let workspace = makeWorkspace({
    provider_ref_json: null,
    provider_state: "provisioning",
    provider_operation_id: "op-create-1",
    provider_operation_kind: "create",
  }) as WorkspaceRecord;
  const createStandalone = mock(async (input: Record<string, unknown>) => {
    workspace = { ...workspace, ...input };
    return workspace;
  });
  const updateProviderProjection = mock(async (_id: string, patch: Record<string, unknown>) => {
    workspace = { ...workspace, ...patch };
    return workspace;
  });
  const updateProviderOperationProjection = mock(
    async (_id: string, input: { operationId: string; operationKind: string; patch: Record<string, unknown> }) => {
      if (
        workspace.provider_operation_id !== input.operationId ||
        workspace.provider_operation_kind !== input.operationKind
      ) {
        return null;
      }
      workspace = { ...workspace, ...input.patch };
      return workspace;
    },
  );
  const beginProviderOperation = mock(
    async (
      _id: string,
      input: {
        operationId: string;
        kind: "cancel" | "archive" | "delete";
        state: "provisioning" | "archiving" | "deleting";
      },
    ) => {
      workspace = {
        ...workspace,
        provider_state: input.state,
        provider_operation_id: workspace.provider_operation_id ?? input.operationId,
        provider_operation_kind: input.kind,
      };
      return workspace;
    },
  );

  return {
    deps: {
      workspaceService: {
        maintenance: createWorkspaceMaintenance(),
        listForProviderReconciliation: async () => [workspace],
        getDefault: async () => null,
        createStandalone,
        updateProviderProjection,
        updateProviderOperationProjection,
        beginProviderOperation,
        get: async () => workspace,
      },
      workspaceProviderRuntime: {
        find: async () => (available ? { context: {} as never, provider: currentProvider as never } : undefined),
      },
      extensionRuntimeCatalog: {
        get: async () => ({
          project: { id: "project-1", name: "Project", shorthand: "PS" },
          enabledSources: [],
          runtime: {
            workspaceTypes: [{ id: "pocketcoder.remote", extensionId: "pocketcoder", name: "remote", provider }],
          },
        }),
      },
    } as never,
    beginProviderOperation,
    createStandalone,
    updateProviderProjection,
    replaceProvider: (next: Record<string, unknown>) => {
      currentProvider = next;
    },
    setAvailable: (value: boolean) => {
      available = value;
    },
  };
};

test.each([
  "create",
  "resolve",
] as const)("disabling a provider during %s retains its accepted reference without restoring readiness", async (phase) => {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const providerRef = { version: 1 as const, data: { remoteId: "accepted" } };
  const ready: WorkspaceProviderResult = {
    state: "ready",
    executionKind: "remote",
    providerRef,
    capabilities: remoteWorkspaceCapabilities,
  };
  const waiting = async () => {
    started.resolve();
    await release.promise;
    return ready;
  };
  const { deps, setAvailable } = makeCreateDeps({
    create: phase === "create" ? waiting : async () => ({ ...ready, state: "provisioning" }),
    resolve: waiting,
  });
  const creating = createProviderBackedWorkspace(deps, {
    projectId: "project-1",
    providerId: "pocketcoder.remote",
    standalone: true,
  });
  await started.promise;
  setAvailable(false);
  release.resolve();
  expect(await creating).toMatchObject({
    provider_state: "provider_missing",
    provider_ref_json: providerRef,
    provider_operation_kind: "create",
    provider_operation_id: expect.any(String),
  });
});

test("deletes an accepted remote create when cancelled before its response and no cancel method exists", async () => {
  const controller = new AbortController();
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<WorkspaceProviderResult>();
  const providerRef = { version: 1 as const, data: { remoteId: "accepted-remote" } };
  const deleteResource = mock(async () => {});
  const { deps } = makeCreateDeps({
    create: async () => {
      started.resolve();
      return response.promise;
    },
    delete: deleteResource,
  });

  const creating = createProviderBackedWorkspace(deps, {
    projectId: "project-1",
    providerId: "pocketcoder.remote",
    standalone: true,
    signal: controller.signal,
  });
  await started.promise;
  controller.abort();
  response.resolve({
    providerRef,
    state: "ready",
    executionKind: "remote",
    capabilities: remoteWorkspaceCapabilities,
  });

  const workspace = await creating;
  expect(deleteResource).toHaveBeenCalledTimes(1);
  expect(deleteResource).toHaveBeenCalledWith(
    {},
    {
      operationId: expect.any(String),
      projectId: "project-1",
      workspaceId: workspace.id,
      providerRef,
    },
  );
  expect(workspace).toMatchObject({
    provider_state: "cancelled",
    provider_operation_id: null,
    provider_operation_kind: null,
    provider_error_json: null,
  });
});

describe("createProviderBackedWorkspace", () => {
  test("stores a remote provider result without a worktree path", async () => {
    const providerResult: WorkspaceProviderResult = {
      providerRef: { version: 1, data: { remoteId: "remote-1" } },
      state: "ready",
      executionKind: "remote",
      executionTarget: {
        kind: "remote",
        providerId: "pocketcoder.remote",
        providerRef: { version: 1, data: { remoteId: "remote-1" } },
        displayPath: "Pocket Coder remote-1",
      },
      displayPath: "Pocket Coder remote-1",
      capabilities: {
        files: "none",
        diff: false,
        merge: false,
        rebase: false,
        delete: true,
      },
    };
    const { deps } = makeCreateDeps({
      params: { image: { type: "text" } },
      create: mock(async () => providerResult),
      resolve: mock(async () => providerResult),
    });

    const workspace = await createProviderBackedWorkspace(deps, {
      projectId: "project-1",
      providerId: "pocketcoder.remote",
      params: { image: "documents" },
      standalone: true,
    });

    expect(workspace).toMatchObject({
      execution_kind: "remote",
      root_path: null,
      provider_state: "ready",
      display_path: "Pocket Coder remote-1",
    });
  });

  test("keeps retry metadata when provider create throws", async () => {
    const { deps, createStandalone } = makeCreateDeps({
      create: mock(async () => {
        throw new Error("remote API unavailable");
      }),
      resolve: mock(async () => {
        throw new Error("unused");
      }),
    });

    const workspace = await createProviderBackedWorkspace(deps, {
      projectId: "project-1",
      providerId: "pocketcoder.remote",
      standalone: true,
    });

    expect(workspace).toMatchObject({
      provider_state: "failed",
      provider_operation_id: createStandalone.mock.calls[0]?.[0].provider_operation_id,
      provider_operation_kind: "create",
      provider_error_json: { retryable: true },
    });
  });

  test("resolves an accepted asynchronous create before returning it to session launch", async () => {
    const provisioning: WorkspaceProviderResult = {
      providerRef: { version: 1, data: { remoteId: "remote-1" } },
      state: "provisioning",
      executionKind: "remote",
      capabilities: remoteWorkspaceCapabilities,
    };
    const resolve = mock(async () => ({ ...provisioning, state: "ready" as const }));
    const { deps } = makeCreateDeps({ create: async () => provisioning, resolve });

    const workspace = await createProviderBackedWorkspace(deps, {
      projectId: "project-1",
      providerId: "pocketcoder.remote",
      standalone: true,
    });

    expect(resolve).toHaveBeenCalledTimes(1);
    expect(workspace.provider_state).toBe("ready");
  });

  test("hands a late create reference to a lifecycle operation without clearing ownership", async () => {
    const providerStarted = Promise.withResolvers<void>();
    const providerResult = Promise.withResolvers<WorkspaceProviderResult>();
    const ready: WorkspaceProviderResult = {
      providerRef: { version: 1, data: { remoteId: "remote-1" } },
      state: "ready",
      executionKind: "remote",
      capabilities: remoteWorkspaceCapabilities,
    };
    const { deps, beginProviderOperation, createStandalone } = makeCreateDeps({
      create: mock(async () => {
        providerStarted.resolve();
        return providerResult.promise;
      }),
    });

    const creating = createProviderBackedWorkspace(deps, {
      projectId: "project-1",
      providerId: "pocketcoder.remote",
      standalone: true,
    });
    await providerStarted.promise;
    await beginProviderOperation("ws-1", {
      operationId: "op-delete",
      kind: "delete",
      state: "deleting",
    });
    providerResult.resolve(ready);

    const workspace = await creating;
    expect(workspace).toMatchObject({
      provider_ref_json: ready.providerRef,
      provider_state: "deleting",
      provider_operation_id: createStandalone.mock.calls[0]?.[0].provider_operation_id,
      provider_operation_kind: "delete",
    });
  });

  test("keeps the create operation recoverable when an async provider omits its reference", async () => {
    const result: WorkspaceProviderResult = {
      state: "provisioning",
      executionKind: "remote",
      capabilities: remoteWorkspaceCapabilities,
    };
    const { deps, createStandalone } = makeCreateDeps({
      create: mock(async () => result),
      resolve: mock(async () => result),
    });

    const workspace = await createProviderBackedWorkspace(deps, {
      projectId: "project-1",
      providerId: "pocketcoder.remote",
      standalone: true,
    });

    expect(workspace).toMatchObject({
      provider_operation_id: createStandalone.mock.calls[0]?.[0].provider_operation_id,
      provider_operation_kind: "create",
      provider_state: "failed",
      provider_error_json: { code: "provider_ref_missing", retryable: true },
    });
  });

  test("keeps an aborted accepted create recoverable when its response is lost", async () => {
    const controller = new AbortController();
    const { deps, createStandalone } = makeCreateDeps({
      create: mock(async (_ctx: unknown, input: { signal?: AbortSignal }) => {
        await new Promise<void>((resolve) => input.signal?.addEventListener("abort", () => resolve(), { once: true }));
        throw new DOMException("The response was lost after acceptance.", "AbortError");
      }),
    });

    const creating = createProviderBackedWorkspace(deps, {
      projectId: "project-1",
      providerId: "pocketcoder.remote",
      standalone: true,
      signal: controller.signal,
    });
    await Bun.sleep(0);
    controller.abort();
    const workspace = await creating;

    expect(workspace).toMatchObject({
      provider_ref_json: null,
      provider_state: "provisioning",
      provider_operation_id: createStandalone.mock.calls[0]?.[0].provider_operation_id,
      provider_operation_kind: "cancel",
      provider_error_json: { retryable: true },
    });
  });

  test("does not settle an accepted create when the provider cannot clean up its resource", async () => {
    const controller = new AbortController();
    const result: WorkspaceProviderResult = {
      providerRef: { version: 1, data: { remoteId: "remote-1" } },
      state: "ready",
      executionKind: "remote",
      capabilities: remoteWorkspaceCapabilities,
    };
    const { deps, updateProviderProjection } = makeCreateDeps({
      create: mock(async () => {
        controller.abort();
        return result;
      }),
    });

    const workspace = await createProviderBackedWorkspace(deps, {
      projectId: "project-1",
      providerId: "pocketcoder.remote",
      standalone: true,
      signal: controller.signal,
    });

    expect(workspace).toMatchObject({
      provider_ref_json: result.providerRef,
      provider_state: "provisioning",
      provider_operation_kind: "cancel",
      provider_error_json: { retryable: true },
    });
    expect(updateProviderProjection.mock.calls.at(-1)?.[1]).toMatchObject({
      provider_ref_json: result.providerRef,
      provider_operation_kind: "cancel",
    });
  });
});

describe("normalizeResult", () => {
  test("keeps a remote create recoverable when a ready result omits its provider reference", () => {
    const normalized = normalizeResult("pocketcoder.remote", {
      state: "ready",
      executionKind: "remote",
      capabilities: remoteWorkspaceCapabilities,
    });

    expect(normalized).toMatchObject({
      provider_state: "failed",
      execution_kind: "remote",
      provider_error_json: { code: "provider_ref_missing", retryable: true },
    });
    expect(normalized).not.toHaveProperty("provider_operation_id");
  });

  test("reads branch from the declared result field and leaves opaque provider refs alone", () => {
    const normalized = normalizeResult("pocketcoder.remote", {
      branch: "remote/WS-1",
      providerRef: {
        version: 1,
        data: { branch: "provider-owned-value", page_token: "next-page", client_credential_id: "public-id" },
      },
      state: "ready",
      executionKind: "remote",
      capabilities: remoteWorkspaceCapabilities,
    });

    expect(normalized.branch).toBe("remote/WS-1");
    expect(normalized.provider_ref_json).toEqual({
      version: 1,
      data: { branch: "provider-owned-value", page_token: "next-page", client_credential_id: "public-id" },
    });
    expect(normalized.provider_state).toBe("ready");
  });

  test("handles cyclic provider values without overflowing", () => {
    const data: Record<string, unknown> = {};
    data.self = data;

    expect(() =>
      normalizeResult("pocketcoder.remote", {
        providerRef: { version: 1, data: data as never },
        state: "ready",
        executionKind: "remote",
        capabilities: remoteWorkspaceCapabilities,
      }),
    ).not.toThrow();
  });

  test("rejects nested provider credential fields", () => {
    for (const data of [
      { authorization: "Bearer credential" },
      { nested: { clientSecret: "credential" } },
      { nested: { refresh_token: "credential" } },
      { nested: { secretAccessKey: "credential" } },
      { nested: { token: "credential" } },
    ] as JsonObject[]) {
      const normalized = normalizeResult("pocketcoder.remote", {
        providerRef: { version: 1, data },
        state: "ready",
        executionKind: "remote",
        capabilities: remoteWorkspaceCapabilities,
      });
      expect(normalized).toMatchObject({
        provider_state: "failed",
        provider_error_json: { code: "provider_result_contains_secret", retryable: false },
      });
      expect(normalized).not.toHaveProperty("provider_operation_id");
      expect(normalized).not.toHaveProperty("provider_operation_kind");
    }
  });

  test("rejects oversized provider references and errors", () => {
    const oversizedRef = normalizeResult("pocketcoder.remote", {
      providerRef: { version: 1, data: { value: "å".repeat(33_000) } },
      state: "ready",
      executionKind: "remote",
      capabilities: remoteWorkspaceCapabilities,
    });
    const oversizedError = normalizeResult("pocketcoder.remote", {
      providerRef: { version: 1, data: { remoteId: "remote-1" } },
      state: "failed",
      executionKind: "remote",
      capabilities: remoteWorkspaceCapabilities,
      error: { code: "remote_failure", message: "å".repeat(2_000), retryable: true },
    });

    expect(oversizedRef).toMatchObject({
      provider_state: "failed",
      provider_error_json: { code: "provider_result_too_large" },
    });
    expect(oversizedError).toMatchObject({
      provider_state: "failed",
      provider_error_json: { code: "provider_result_too_large" },
    });
  });

  test("rejects execution targets that disagree with their execution kind", () => {
    expect(
      normalizeResult("pocketcoder.remote", {
        providerRef: { version: 1, data: { remoteId: "remote-1" } },
        state: "ready",
        executionKind: "remote",
        executionTarget: { kind: "local", rootPath: "/tmp/not-remote" },
        capabilities: remoteWorkspaceCapabilities,
      }),
    ).toMatchObject({ provider_state: "failed", provider_error_json: { code: "provider_result_invalid" } });

    expect(
      normalizeResult("pocketcoder.local-provider", {
        state: "ready",
        executionKind: "local",
        capabilities: remoteWorkspaceCapabilities,
      }),
    ).toMatchObject({ provider_state: "failed", provider_error_json: { code: "provider_result_invalid" } });
  });
});

test("accepted creation keeps its pre-allocation discovery decision", async () => {
  const create = mock(async () => ({
    providerRef: { version: 1, data: {} },
    state: "ready",
    executionKind: "remote",
    capabilities: remoteWorkspaceCapabilities,
  }));
  let allocated = false;
  const discovery = mock(async () =>
    allocated ? null : { params: { repository: { type: "text", defaultValue: "accepted" } } },
  );
  const fixture = makeCreateDeps({ discover: discovery, create });
  const service = (fixture.deps as unknown as { workspaceService: unknown }).workspaceService as {
    createStandalone(input: Record<string, unknown>): Promise<unknown>;
  };
  const allocate = service.createStandalone;
  service.createStandalone = async (input) => {
    allocated = true;
    return allocate(input);
  };
  const workspace = await createProviderBackedWorkspace(fixture.deps, {
    projectId: "project-1",
    providerId: "pocketcoder.remote",
    standalone: true,
  });
  expect(workspace.provider_state).toBe("ready");
  expect(create).toHaveBeenCalledTimes(1);
  expect(discovery).toHaveBeenCalledTimes(1);
});

test.each(["resolve", "cancel"])("a late create uses the replacement provider to %s", async (action) => {
  const controller = new AbortController();
  const providerRef = { version: 1 as const, data: { remoteId: "accepted" } };
  const accepted = { providerRef, executionKind: "remote", capabilities: remoteWorkspaceCapabilities };
  const resolve = mock(async () => ({ ...accepted, state: "ready" }));
  const cancel = mock(async () => {});
  const { deps, replaceProvider } = makeCreateDeps({
    create: async () => {
      replaceProvider({ resolve, cancel });
      if (action === "cancel") controller.abort();
      return { ...accepted, state: "provisioning" };
    },
  });
  const result = await createProviderBackedWorkspace(deps, {
    projectId: "project-1",
    providerId: "pocketcoder.remote",
    standalone: true,
    signal: action === "cancel" ? controller.signal : undefined,
  });
  expect(action === "cancel" ? cancel : resolve).toHaveBeenCalledWith({}, expect.objectContaining({ providerRef }));
  expect(result.provider_state).toBe(action === "cancel" ? "cancelled" : "ready");
});

test("cancellation survives a missing provider until it can clean up the late reference", async () => {
  const controller = new AbortController();
  const providerRef = { version: 1, data: { remoteId: "late" } };
  const cancel = mock(async () => ({
    state: "cancelled",
    providerRef,
    executionKind: "remote",
    capabilities: remoteWorkspaceCapabilities,
  }));
  const { deps, setAvailable } = makeCreateDeps({
    create: async () => {
      setAvailable(false);
      controller.abort();
      return { state: "ready", providerRef, executionKind: "remote", capabilities: remoteWorkspaceCapabilities };
    },
    cancel,
  });
  const result = await createProviderBackedWorkspace(deps, {
    projectId: "project-1",
    providerId: "pocketcoder.remote",
    standalone: true,
    signal: controller.signal,
  });
  expect(result).toMatchObject({ provider_ref_json: providerRef, provider_operation_kind: "cancel" });
  expect(cancel).not.toHaveBeenCalled();
  setAvailable(true);
  await reconcileProviderWorkspaces(deps, "project-1");
  expect(cancel).toHaveBeenCalledWith({}, expect.objectContaining({ providerRef }));
});
