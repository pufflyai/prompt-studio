import type {
  ExtensionContextBase,
  WorkspaceProviderRef,
  WorkspaceProviderResult,
} from "pstdio-api-contracts/extension-kernel";
import { cancelWorkspaceSessions } from "./cancel-workspace-sessions";
import type { WorkspacesRouteDeps } from "./deps";
import { releaseWorkspaceAttachments } from "./workspace-attachments-api";
import { removeInactiveWorkspaceProviderDirectory } from "./workspace-provider-directory";
import {
  cancelledProviderPatch,
  failedOperationPatch,
  isMergeCleanupPending,
  missingProviderPatch,
  pendingCreateCancellationPatch,
  projectionBase,
  type WorkspaceProviderOperationKind,
  type WorkspaceRecord,
} from "./workspace-provider-projection";
import {
  findWorkspaceProvider,
  runWorkspaceProviderOperation,
  type WorkspaceProviderHandle,
} from "./workspace-provider-runtime";
import { isBuiltInProviderId, normalizeResult } from "./workspace-provider-service";

export type WorkspaceProviderLifecycleDeps = WorkspacesRouteDeps;

export const assertWorkspaceDeleteAllowed = (workspace: WorkspaceRecord, preserveMergedWork = false) => {
  if (!preserveMergedWork && isMergeCleanupPending(workspace))
    throw new Error("Finish the recorded workspace merge cleanup before deleting it.");
  if (workspace.is_default) throw new Error("Default workspace cannot be deleted.");
  if (!workspace.provider_capabilities_json.delete) {
    throw new Error("Workspace provider does not allow deletion.");
  }
};

const updateMissingProvider = (deps: WorkspaceProviderLifecycleDeps, workspace: WorkspaceRecord) =>
  deps.workspaceService.updateProviderProjection(workspace.id, missingProviderPatch(workspace));

const persistOperation = async (
  deps: WorkspaceProviderLifecycleDeps,
  workspace: WorkspaceRecord,
  kind: Exclude<WorkspaceProviderOperationKind, "create">,
  state: "provisioning" | "archiving" | "deleting",
) => {
  const pending = await deps.workspaceService.beginProviderOperation(workspace.id, {
    operationId: crypto.randomUUID(),
    kind,
    state,
  });
  if (!pending) throw new Error(`Workspace not found: ${workspace.id}`);
  if (pending.provider_operation_kind !== kind || !pending.provider_operation_id) {
    throw new Error(
      `Workspace provider operation already in progress: ${pending.provider_operation_kind ?? "unknown"}`,
    );
  }
  return pending;
};

const updateFailedOperation = (
  deps: WorkspaceProviderLifecycleDeps,
  workspace: WorkspaceRecord,
  input: {
    kind: WorkspaceProviderOperationKind;
    operationId: string;
    state: "failed" | "provisioning" | "archiving" | "deleting";
    error: unknown;
  },
) => deps.workspaceService.updateProviderProjection(workspace.id, failedOperationPatch(workspace, input));

const providerHandle = (deps: WorkspaceProviderLifecycleDeps, workspace: WorkspaceRecord) =>
  findWorkspaceProvider(deps, {
    projectId: workspace.project_id,
    providerId: workspace.provider_id,
    workspaceId: workspace.id,
    workspaceDir: workspace.execution_kind === "local" ? (workspace.root_path ?? undefined) : undefined,
  });

const runProviderMutation = async (
  deps: WorkspaceProviderLifecycleDeps,
  workspace: WorkspaceRecord,
  input: {
    kind: Exclude<WorkspaceProviderOperationKind, "create" | "delete">;
    pendingState: "provisioning" | "archiving";
    handle: WorkspaceProviderHandle;
    mutate: (
      context: ExtensionContextBase,
      input: {
        operationId: string;
        projectId: string;
        workspaceId: string;
        providerRef: WorkspaceProviderRef;
      },
    ) => Promise<WorkspaceProviderResult> | WorkspaceProviderResult;
    fallbackState: "cancelled" | "archived";
    operationId?: string;
  },
) => {
  const pending = input.operationId
    ? workspace
    : await persistOperation(deps, workspace, input.kind, input.pendingState);
  const operationId = input.operationId ?? pending.provider_operation_id!;
  try {
    await releaseWorkspaceAttachments(deps, pending);
    const result = await runWorkspaceProviderOperation(input.handle, (ctx) =>
      input.mutate(ctx, {
        operationId,
        projectId: workspace.project_id,
        workspaceId: workspace.id,
        providerRef: workspace.provider_ref_json as WorkspaceProviderRef,
      }),
    );
    const normalized = result
      ? normalizeResult(workspace.provider_id, result, {
          providerRef: workspace.provider_ref_json as unknown as WorkspaceProviderRef,
        })
      : {
          ...projectionBase(workspace),
          provider_state: input.fallbackState,
          provider_operation_id: null,
          provider_operation_kind: null,
          provider_error_json: null,
        };
    return (await deps.workspaceService.updateProviderProjection(workspace.id, normalized)) ?? workspace;
  } catch (error) {
    return (
      (await updateFailedOperation(deps, workspace, {
        kind: input.kind,
        operationId,
        state: input.pendingState,
        error,
      })) ?? workspace
    );
  }
};

export const finalizeWorkspaceDelete = async (
  deps: WorkspaceProviderLifecycleDeps,
  workspace: WorkspaceRecord,
  options?: { forget?: boolean },
) => {
  const sessions = await deps.workspaceSessionService.listByWorkspace(workspace.id);
  if (options?.forget) {
    // Commit the guard before session changes. Persisted workspace/session links
    // let a retry finish cleanup even when the record was already forgotten.
    if (!workspace.deleted_at && !(await deps.workspaceService.softDelete(workspace.id, options))) {
      throw new Error(
        "Workspace changed before it could be forgotten. Check its provider and backing resource before retrying.",
      );
    }
    await cancelWorkspaceSessions(deps, workspace.id);
  }
  // Session writes share one database. Parallel workspaces must not multiply
  // into an unbounded queue of writes and sync events for long session histories.
  for (const session of sessions) {
    if (!session.archived) await deps.sessionService.archive(session.id);
  }
  if (!options?.forget) await deps.workspaceService.softDelete(workspace.id);
};

export const cancelProviderBackedWorkspace = async (
  deps: WorkspaceProviderLifecycleDeps,
  workspace: WorkspaceRecord,
) => {
  if (workspace.provider_state !== "provisioning") return workspace;

  const builtIn = isBuiltInProviderId(workspace.provider_id);
  if (builtIn) {
    return (
      (await deps.workspaceService.updateProviderProjection(workspace.id, cancelledProviderPatch(workspace))) ??
      workspace
    );
  }
  if (!workspace.provider_ref_json) {
    const operationId = workspace.provider_operation_id ?? crypto.randomUUID();
    return (
      (await deps.workspaceService.updateProviderProjection(
        workspace.id,
        pendingCreateCancellationPatch(
          workspace,
          operationId,
          new Error("The accepted provider create has not returned a reference yet."),
        ),
      )) ?? workspace
    );
  }

  const pending = await persistOperation(deps, workspace, "cancel", "provisioning");
  const operationId = pending.provider_operation_id!;
  const handle = await providerHandle(deps, pending);
  if (!handle) return (await updateMissingProvider(deps, pending)) ?? pending;

  if (handle.provider.cancel) {
    return runProviderMutation(deps, pending, {
      kind: "cancel",
      pendingState: "provisioning",
      handle,
      mutate: (ctx, input) => handle.provider.cancel!(ctx, input),
      fallbackState: "cancelled",
      operationId,
    });
  }
  if (!handle.provider.delete) {
    const error = new Error(`Workspace provider cannot clean up its cancelled create: ${workspace.provider_id}`);
    return (
      (await updateFailedOperation(deps, pending, {
        kind: "cancel",
        operationId,
        state: "provisioning",
        error,
      })) ?? pending
    );
  }

  try {
    await releaseWorkspaceAttachments(deps, pending);
    await runWorkspaceProviderOperation(handle, (ctx) =>
      handle.provider.delete!(ctx, {
        operationId,
        projectId: workspace.project_id,
        workspaceId: workspace.id,
        providerRef: workspace.provider_ref_json as WorkspaceProviderRef,
      }),
    );
    return (
      (await deps.workspaceService.updateProviderProjection(workspace.id, cancelledProviderPatch(pending))) ?? pending
    );
  } catch (error) {
    return (
      (await updateFailedOperation(deps, pending, {
        kind: "cancel",
        operationId,
        state: "provisioning",
        error,
      })) ?? pending
    );
  }
};

export const cleanupProviderBackedWorkspace = async (
  deps: WorkspaceProviderLifecycleDeps,
  workspace: WorkspaceRecord,
  kind: "delete" | "cancel" = "delete",
) => {
  await cancelWorkspaceSessions(deps, workspace.id);
  if (isBuiltInProviderId(workspace.provider_id)) {
    await releaseWorkspaceAttachments(deps, workspace);
    return false;
  }

  const state = kind === "delete" ? "deleting" : "provisioning";
  const pending = await persistOperation(deps, workspace, kind, state);
  const operationId = pending.provider_operation_id!;
  const handle = await providerHandle(deps, pending);
  if (!handle) {
    await updateMissingProvider(deps, pending);
    throw new Error(`Workspace provider is not available: ${workspace.provider_id}`);
  }
  if (!pending.provider_ref_json) {
    if (workspace.provider_state === "failed" && workspace.provider_operation_kind === "create") {
      try {
        await removeInactiveWorkspaceProviderDirectory(
          deps,
          {
            projectId: pending.project_id,
            providerId: pending.provider_id,
            workspaceId: pending.id,
          },
          operationId,
        );
      } catch (error) {
        await updateFailedOperation(deps, pending, { kind: "delete", operationId, state: "deleting", error });
        throw error;
      }
    }
    const error = new Error(`Workspace provider create reference is not available yet: ${workspace.provider_id}`);
    await updateFailedOperation(deps, pending, { kind, operationId, state, error });
    throw error;
  }
  if (!handle.provider.delete) {
    const error = new Error(`Workspace provider cannot delete its remote resource: ${workspace.provider_id}`);
    await updateFailedOperation(deps, pending, { kind, operationId, state, error });
    throw error;
  }
  try {
    await releaseWorkspaceAttachments(deps, pending);
    await runWorkspaceProviderOperation(handle, (ctx) =>
      handle.provider.delete!(ctx, {
        operationId,
        projectId: workspace.project_id,
        workspaceId: workspace.id,
        providerRef: pending.provider_ref_json as WorkspaceProviderRef,
      }),
    );
    if (kind === "cancel")
      await deps.workspaceService.updateProviderProjection(workspace.id, {
        ...cancelledProviderPatch(pending),
        branch: null,
        root_path: null,
        display_path: null,
      });
    return true;
  } catch (error) {
    await updateFailedOperation(deps, pending, { kind, operationId, state, error });
    throw error;
  }
};

export const deleteProviderBackedWorkspace = async (
  deps: WorkspaceProviderLifecycleDeps,
  workspace: WorkspaceRecord,
) => {
  assertWorkspaceDeleteAllowed(workspace);
  return cleanupProviderBackedWorkspace(deps, workspace);
};

// Backing-only removal retains the workspace, including during crash recovery.
// The existing cancel operation has that intent; delete recovery removes records.
export const removeProviderWorkspaceBacking = async (
  deps: WorkspaceProviderLifecycleDeps,
  workspace: WorkspaceRecord,
) => {
  assertWorkspaceDeleteAllowed(workspace);
  return cleanupProviderBackedWorkspace(deps, workspace, "cancel");
};
