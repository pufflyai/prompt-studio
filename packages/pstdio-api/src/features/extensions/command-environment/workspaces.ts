import { workspaceQuerySchema } from "pstdio-api-contracts";
import type {
  CreateExtensionWorkspaceInput,
  ExtensionWorkspaceCreateInput,
  WorkspaceProviderRef,
} from "pstdio-api-contracts/extension-kernel";
import { legacyResourceOwner } from "pstdio-db";
import { type CommandRunnerEnvironment, createReadBoundary, type InvocationScope } from "pstdio-extensions";
import { queryReadableWorkspaces, readableWorkspaces } from "../../../services/personal-history/queries";
import { readDeviceWorkspaceCapacity } from "../../workspaces/device-capacity";
import { toExtensionWorkspace } from "../../workspaces/extension-workspace";
import { removeWorkspaceWorktree } from "../../workspaces/remove-workspace-worktree";
import { createWorkspaceAttachmentsApi } from "../../workspaces/workspace-attachments-api";
import { deleteWorkspace } from "../../workspaces/workspace-deletion";
import { listWorkspaceProviders } from "../../workspaces/workspace-provider-catalog";
import { cancelProviderBackedWorkspace } from "../../workspaces/workspace-provider-lifecycle";
import {
  createProviderBackedWorkspace,
  resolveWorkspaceExecutionTarget,
} from "../../workspaces/workspace-provider-service";
import type { ExtensionsRouteDeps } from "../deps";
import { fireExtensionEventAsync } from "../extension-event-runtime";
import { validateLegacyAnchors } from "./resource-link-policy";
import { createResourceLinksApi } from "./resource-links";
import type { CommandEnvironmentRuntimeDeps } from "./types";
import { createWorkspacePresentationApi } from "./workspace-presentation";

type WorkspaceRecord = NonNullable<Awaited<ReturnType<ExtensionsRouteDeps["workspaceService"]["get"]>>>;
type LocalExecutionTarget = Awaited<ReturnType<typeof resolveWorkspaceExecutionTarget>>;

const projectedExecutionTarget = (
  workspace: WorkspaceRecord,
  localTarget: LocalExecutionTarget,
  providerRef: WorkspaceProviderRef | null,
) => {
  if (workspace.execution_kind === "local") {
    if (!localTarget) return undefined;
    return {
      kind: "local" as const,
      rootPath: localTarget.root,
      displayPath: workspace.display_path ?? undefined,
    };
  }
  if (!providerRef) return undefined;
  return {
    kind: "remote" as const,
    providerId: workspace.provider_id,
    providerRef,
    displayPath: workspace.display_path ?? undefined,
  };
};

export const createExtensionWorkspace = async (
  deps: ExtensionsRouteDeps,
  input: {
    projectId: string;
    workspaceInput: ExtensionWorkspaceCreateInput | CreateExtensionWorkspaceInput;
    signal?: AbortSignal;
  },
  runtimeDeps: CommandEnvironmentRuntimeDeps,
) => {
  const workspaceInput =
    "providerId" in input.workspaceInput
      ? input.workspaceInput
      : {
          projectId: input.workspaceInput.project_id,
          providerId: input.workspaceInput.provider_id,
          shorthandBase: input.workspaceInput.shorthand_base,
          params: input.workspaceInput.params,
          anchors: input.workspaceInput.anchors,
        };
  if (workspaceInput.projectId && workspaceInput.projectId !== input.projectId) {
    throw new Error("Workspace project must match the command project.");
  }
  const projectId = input.projectId;
  const anchors = workspaceInput.anchors ?? [];
  const shorthandBase = workspaceInput.shorthandBase;

  const workspace = await createProviderBackedWorkspace(deps, {
    projectId,
    shorthandBase,
    anchors,
    providerId: workspaceInput.providerId,
    params: workspaceInput.params,
    standalone: !shorthandBase,
    provision: (workspace, repoPath) => runtimeDeps.runWorkspaceProvisioning(deps, { projectId, workspace, repoPath }),
    signal: input.signal,
  });
  return toExtensionWorkspace(workspace);
};

export const createWorkspacesApi = (
  deps: ExtensionsRouteDeps,
  input: { projectId: string; extensionId?: string; signal?: AbortSignal; scope?: InvocationScope },
  runtimeDeps: CommandEnvironmentRuntimeDeps,
): CommandRunnerEnvironment["workspaces"] => {
  const read = createReadBoundary(input.signal);
  // Cancelling a create makes the host clean up a workspace its provider already accepted. The
  // invocation's caller can stop waiting for extension code at once, so a cancelled invocation
  // ends only after the creates it started, and that cleanup, have settled.
  const creating = new Set<Promise<unknown>>();
  const scope = input.scope;
  scope?.register(async () => {
    if (scope.signal.aborted) await Promise.allSettled(creating);
  });
  const getScopedWorkspace = async (id: string) => {
    const workspace = await deps.workspaceService.get(id);
    return workspace?.project_id === input.projectId ? workspace : null;
  };
  const requireScopedWorkspace = async (id: string) => {
    const workspace = await getScopedWorkspace(id);
    if (!workspace) throw new Error(`Workspace not found: ${id}`);
    return workspace;
  };
  const projectWorkspace = toExtensionWorkspace;
  const projectOptionalWorkspace = async (workspace: WorkspaceRecord | null) =>
    workspace ? projectWorkspace(workspace) : null;

  return {
    ...createWorkspacePresentationApi(deps, input),
    attachments: createWorkspaceAttachmentsApi(deps, input),
    getCapacity: (options) => read(() => readDeviceWorkspaceCapacity(deps, input, options)),
    updateCapacity: async (value) => {
      input.signal?.throwIfAborted();
      return deps.workspaceCapacityService.update(value);
    },
    listProviders: () => read(() => listWorkspaceProviders(deps, input.projectId)),
    getDefault: async () =>
      read(async () => projectOptionalWorkspace(await read(() => deps.workspaceService.getDefault(input.projectId)))),
    query: (query) =>
      read(async () => {
        const page = await queryReadableWorkspaces(deps, input.projectId, workspaceQuerySchema.parse(query ?? {}));
        return { items: page.rows.map(projectWorkspace), nextCursor: page.nextCursor };
      }),
    list: async () =>
      read(async () =>
        Promise.all(
          (await read(() => readableWorkspaces(deps, input.projectId))).map((workspace) => projectWorkspace(workspace)),
        ),
      ),
    get: async (id) =>
      read(async () =>
        projectOptionalWorkspace(
          (await read(() => getScopedWorkspace(id))) ??
            (await deps.personalHistoryService.getWorkspace(id, input.projectId)),
        ),
      ),
    getByShorthand: async (shorthand) =>
      read(async () =>
        projectOptionalWorkspace(
          (await read(() => deps.workspaceService.getByShorthand(input.projectId, shorthand))) ??
            (await deps.personalHistoryService.getWorkspaceByShorthand(input.projectId, shorthand)),
        ),
      ),
    create: async (workspaceInput) => {
      input.signal?.throwIfAborted();
      const creation = createExtensionWorkspace(
        deps,
        { projectId: input.projectId, workspaceInput, signal: input.signal },
        runtimeDeps,
      );
      creating.add(creation);
      try {
        const workspace = await creation;
        input.signal?.throwIfAborted();
        return workspace;
      } finally {
        creating.delete(creation);
      }
    },
    addAnchors: async (id, anchors) => {
      await requireScopedWorkspace(id);
      await validateLegacyAnchors(
        deps,
        { type: "workspace", id, projectId: input.projectId, extensionId: "pstdio" },
        anchors,
      );
      await deps.workspaceService.addAnchors(id, anchors);
    },
    removeAnchors: async (id, refs) => {
      await requireScopedWorkspace(id);
      await createResourceLinksApi(deps, input).removeAnchors(
        { type: "workspace", id, extensionId: "pstdio" },
        refs.map((ref) => ({ ...ref, extensionId: legacyResourceOwner(ref) })),
      );
    },
    resolve: async (id) => {
      const workspace = await read(() => requireScopedWorkspace(id));
      const localTarget = await read(() => resolveWorkspaceExecutionTarget(deps, id));
      const providerRef = workspace.provider_ref_json as WorkspaceProviderRef | null;
      if (workspace.execution_kind === "remote" && !providerRef) {
        throw new Error(`Workspace provider reference not found: ${id}`);
      }
      if (workspace.execution_kind === "local" && workspace.provider_state === "ready" && !localTarget) {
        throw new Error(`Local workspace execution target is not available: ${id}`);
      }
      const executionTarget = projectedExecutionTarget(workspace, localTarget, providerRef);
      return {
        ...(providerRef ? { providerRef } : {}),
        state: workspace.provider_state,
        executionKind: workspace.execution_kind,
        ...(executionTarget ? { executionTarget } : {}),
        displayPath: workspace.display_path ?? undefined,
        capabilities: workspace.provider_capabilities_json,
        error: workspace.provider_error_json
          ? {
              code: workspace.provider_error_json.code,
              message: workspace.provider_error_json.message,
              retryable: workspace.provider_error_json.retryable,
            }
          : undefined,
      };
    },
    cancel: async (id) => {
      const workspace = await requireScopedWorkspace(id);
      return projectWorkspace(await cancelProviderBackedWorkspace(deps, workspace));
    },
    removeWorktree: async (id) => {
      const workspace = await requireScopedWorkspace(id);
      const removed = await removeWorkspaceWorktree(deps, workspace, {
        cleanup: runtimeDeps.deleteProviderBackedWorkspace,
        fireEvent: runtimeDeps.fireExtensionEventAsync ?? fireExtensionEventAsync,
      });
      return { removed };
    },
    delete: async (id) => deleteWorkspace(deps, await requireScopedWorkspace(id), runtimeDeps),
  };
};
