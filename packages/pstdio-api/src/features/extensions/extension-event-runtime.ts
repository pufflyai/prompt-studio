import type { EventRef, JsonObject, QueryChangeEnvelope, Struct } from "pstdio-api-contracts/extension-kernel";
import { createCommandRunner } from "pstdio-extensions";
import { apiLogger } from "../../lib/logger";
import { createCommandEnvironment } from "./command-environment";
import type { ExtensionsRouteDeps } from "./deps";
import { publishExtensionEventNotifications } from "./extension-event-notifications";
import { createExtensionLogger } from "./extension-logger";
import type { ProjectExtensionRuntimeSnapshot } from "./project-extension-runtime-snapshot";
import {
  authorizeRuntimeInvocation,
  runtimeInvocationGuard,
  runWithRuntimeSnapshot,
} from "./project-runtime-execution";

export type ExtensionEventDeps = ExtensionsRouteDeps;
type WorkspaceSnapshot = NonNullable<Awaited<ReturnType<ExtensionsRouteDeps["workspaceService"]["get"]>>>;

const eventIdFor = (event: EventRef | string) => (typeof event === "string" ? event : event.id);

const stringValue = (value: unknown) => (typeof value === "string" && value.length > 0 ? value : undefined);

const resolveEventContext = async <TPayload extends Struct>(
  deps: ExtensionEventDeps,
  projectId: string,
  payload: TPayload,
  workspaceSnapshot?: WorkspaceSnapshot,
) => {
  const home = await deps.workspaceService.getDefault(projectId);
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
  let initialDispatch = true;
  const runner = createCommandRunner(snapshot.runtime, {
    guardInvocation: runtimeInvocationGuard(snapshot),
    authorizeInvocation: authorizeRuntimeInvocation(snapshot),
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
  const dispatch = () =>
    runWithRuntimeSnapshot(
      () => deps.extensionRuntimeCatalog.get(projectId),
      {},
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
