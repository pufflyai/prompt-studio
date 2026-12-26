import {
  type EventRef,
  gitEvents,
  type JsonObject,
  type QueryChangeEnvelope,
  type Struct,
  workspaceEvents,
} from "pst-api-contracts/extension-kernel";
import { createCommandRunner } from "pst-extensions";
import { apiLogger } from "../../lib/logger";
import type { WorkspaceMergeSnapshot } from "../workspaces/workspace-merge-receipts";
import { createCommandEnvironment } from "./command-environment";
import type { ExtensionsRouteDeps } from "./deps";
import { publishExtensionEventNotifications } from "./extension-event-notifications";
import { createExtensionLogger, logCommandFailure } from "./extension-logger";
import type { ProjectExtensionRuntimeSnapshot } from "./project-extension-runtime-snapshot";
import {
  authorizeRuntimeInvocation,
  runtimeInvocationGuard,
  runWithRuntimeSnapshot,
} from "./project-runtime-execution";

export type ExtensionEventDeps = ExtensionsRouteDeps;
type WorkspaceMergeContext = {
  kind: "workspace-merge";
  workspace: WorkspaceMergeSnapshot;
  repoPath: string;
  allowLiveWorkspace: boolean;
};
type WorkspaceSnapshot =
  | NonNullable<Awaited<ReturnType<ExtensionsRouteDeps["workspaceService"]["get"]>>>
  | WorkspaceMergeContext;

const eventIdFor = (event: EventRef | string) => (typeof event === "string" ? event : event.id);

const stringValue = (value: unknown) => (typeof value === "string" && value.length > 0 ? value : undefined);

const resolveMergeEventContext = async (
  deps: ExtensionEventDeps,
  projectId: string,
  payload: Struct,
  workspaceSnapshot: WorkspaceMergeContext,
  projectDir?: string,
) => {
  const snapshot = workspaceSnapshot.workspace;
  if (snapshot.project_id !== projectId) throw new Error("Workspace not found for project.");
  const current = await deps.workspaceService.get(snapshot.id);
  const live =
    workspaceSnapshot.allowLiveWorkspace &&
    current?.project_id === projectId &&
    !current.deleted_at &&
    current.provider_state === "ready" &&
    current.root_path === snapshot.root_path &&
    current.branch === snapshot.branch &&
    current.execution_kind === "local";
  return {
    trustedPayload: {
      ...payload,
      projectId,
      workspaceId: snapshot.id,
      workspace: snapshot,
      workspaceDir: live ? snapshot.root_path : undefined,
      projectDir: projectDir,
      repoPath: workspaceSnapshot.repoPath,
      branch: snapshot.branch,
      providerId: snapshot.provider_id,
    } as JsonObject,
    workspaceDir: live ? snapshot.root_path : undefined,
    workspaceId: live ? snapshot.id : undefined,
  };
};

const resolveEventContext = async <TPayload extends Struct>(
  deps: ExtensionEventDeps,
  projectId: string,
  payload: TPayload,
  workspaceSnapshot?: WorkspaceSnapshot,
) => {
  const home = await deps.workspaceService.getDefault(projectId);
  if (workspaceSnapshot && "kind" in workspaceSnapshot)
    return resolveMergeEventContext(deps, projectId, payload, workspaceSnapshot, home?.root_path ?? undefined);
  const requestedWorkspaceId = stringValue((payload as { workspaceId?: unknown }).workspaceId);
  const workspace =
    workspaceSnapshot ?? (requestedWorkspaceId ? await deps.workspaceService.get(requestedWorkspaceId) : home);
  if ((requestedWorkspaceId || workspaceSnapshot) && (!workspace || workspace.project_id !== projectId))
    throw new Error("Workspace not found for project.");
  const workspaceDir =
    workspace && !workspace.deleted_at && workspace.execution_kind === "local"
      ? (workspace.root_path ?? undefined)
      : undefined;
  const trustedPayload = { ...payload, projectId } as JsonObject;
  for (const key of ["workspaceId", "workspace", "workspaceDir", "projectDir", "repoPath", "branch"])
    delete trustedPayload[key];
  if (workspace) {
    trustedPayload.workspaceId = workspace.id;
    trustedPayload.workspace = workspace as unknown as JsonObject;
    trustedPayload.providerId = workspace.provider_id;
    if (workspaceDir) trustedPayload.workspaceDir = workspaceDir;
    if (workspace.branch) trustedPayload.branch = workspace.branch;
  }
  if (home?.root_path) {
    trustedPayload.projectDir = home.root_path;
    trustedPayload.repoPath = home.root_path;
  }
  return { trustedPayload, workspaceDir, workspaceId: workspace?.id };
};

const dispatchExtensionEvent = async <TPayload extends Struct>(
  deps: ExtensionEventDeps,
  projectId: string,
  event: EventRef<TPayload> | string,
  payload: TPayload,
  snapshot: ProjectExtensionRuntimeSnapshot,
  workspaceSnapshot?: WorkspaceSnapshot,
  refresh?: Omit<QueryChangeEnvelope, "projectId">,
  options: { broadcast?: boolean } = {},
) => {
  const eventId = eventIdFor(event);
  const context = await resolveEventContext(deps, projectId, payload, workspaceSnapshot);
  if (eventId === gitEvents.merged.id && !(workspaceSnapshot && "kind" in workspaceSnapshot))
    delete context.trustedPayload.sourceCommitSha;
  let initialDispatch = true;
  const runner = createCommandRunner(snapshot.runtime, {
    guardInvocation: runtimeInvocationGuard(snapshot),
    authorizeInvocation: authorizeRuntimeInvocation(snapshot),
    onCommandFailure: logCommandFailure,
    createLogger: createExtensionLogger,
    onWillDispatchEvent: (eventId, refresh) => {
      if (!initialDispatch || options.broadcast !== false)
        publishExtensionEventNotifications(deps.eventBus, snapshot.runtime, eventId, { ...refresh, projectId });
      initialDispatch = false;
    },
    buildEnvironment: (input) =>
      createCommandEnvironment(deps, snapshot.enabledSources, {
        artifactMounts: snapshot.runtime.artifactMounts,
        extensionId: input.extensionId,
        eventId,
        name: input.name,
        project: snapshot.project,
        projectId: input.projectId,
        workspaceDir: context.workspaceDir,
        workspaceId: context.workspaceId,
        settings: snapshot.runtime.settings,
      }),
  });

  return runner.dispatchEvent({
    eventId,
    projectId,
    payload: context.trustedPayload,
    refresh,
  });
};

export const fireExtensionEvent = <TPayload extends Struct>(
  deps: ExtensionEventDeps,
  projectId: string,
  event: EventRef<TPayload> | string,
  payload: TPayload,
  workspaceSnapshot?: WorkspaceSnapshot,
  refresh?: Omit<QueryChangeEnvelope, "projectId">,
  options?: { broadcast?: boolean },
) => {
  // A gateway can live through many harness upgrades. Each new workspace belongs
  // to the current host configuration, even when a command owns an older lease.
  const id = eventIdFor(event);
  const lifecycle = id === workspaceEvents.provision.id || id === workspaceEvents.ready.id;
  const dispatch = () =>
    runWithRuntimeSnapshot(
      () => deps.extensionRuntimeCatalog.get(projectId, lifecycle ? "current" : "inherit"),
      { commandId: id },
      (snapshot) =>
        dispatchExtensionEvent(deps, projectId, event, payload, snapshot, workspaceSnapshot, refresh, options),
    );
  return deps.projectService?.work?.run(projectId, dispatch) ?? dispatch();
};

export const fireExtensionEventAsync = <TPayload extends Struct>(
  deps: ExtensionEventDeps,
  projectId: string,
  event: EventRef<TPayload> | string,
  payload: TPayload,
  workspaceSnapshot?: WorkspaceSnapshot,
  refresh?: Omit<QueryChangeEnvelope, "projectId">,
  options?: { broadcast?: boolean },
) => {
  const eventId = eventIdFor(event);
  void fireExtensionEvent(deps, projectId, event, payload, workspaceSnapshot, refresh, options).catch((err) => {
    apiLogger.warn(
      { err, event: "extension.event.dispatch_failed", event_id: eventId, project_id: projectId },
      "Extension event dispatch failed",
    );
  });
};
