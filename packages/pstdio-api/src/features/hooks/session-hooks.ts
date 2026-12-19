import type { EventRef, ResourceAnchor, SessionLifecyclePayload } from "pstdio-api-contracts/extension-kernel";
import { apiLogger } from "../../lib/logger";
import type { RouteDeps } from "../deps";
import { fireExtensionEvent } from "../extensions/extension-event-runtime";
import { waitForWorkspaceReady } from "../workspaces/wait-for-ready";
import { resolveWorkspaceLocation } from "../workspaces/workspace-provider-execution-target";

type SessionStatus =
  | "in_progress"
  | "awaiting_input"
  | "queued"
  | "completed"
  | "failed"
  | "cancelled"
  | "disconnected";

type SessionRecord = {
  id: string;
  project_id: string;
  status: string;
  original_session_id?: string | null;
  anchors_json?: ResourceAnchor[] | null;
};

export type SessionHookDeps = Pick<
  RouteDeps,
  | "extensionApiMode"
  | "invocationAuthority"
  | "environmentService"
  | "accountService"
  | "artifactMountWrites"
  | "personalHistoryService"
  | "accountService"
  | "assetTransferService"
  | "automationService"
  | "activityEventsService"
  | "eventBus"
  | "boardViewsService"
  | "extensionAutomationPreferencesService"
  | "extensionConnectionService"
  | "extensionProcessEnvironment"
  | "extensionProcessOwners"
  | "extensionFileService"
  | "extensionRuntimeCatalog"
  | "extensionResourceSequencesService"
  | "projectInfoService"
  | "resourceLinksService"
  | "extensionService"
  | "extensionInstallations"
  | "extensionSettingsDBService"
  | "preferencesDBService"
  | "extensionSettingsService"
  | "extensionStorageService"
  | "storagePositions"
  | "fileService"
  | "harnessRegistry"
  | "notificationService"
  | "projectService"
  | "workspaceService"
  | "sessionQueueEntriesService"
  | "sessionQueueLifecycle"
  | "sessionService"
  | "skillService"
  | "settingsService"
  | "localDevice"
  | "workspaceCapacityService"
  | "workspaceSessionService"
>;

// The session lifecycle payload carries only generic fields. A domain extension
// derives its resource from the workspace anchors, so the host stays decoupled
// from any specific extension.
export const resolveSessionLifecyclePayload = async (deps: SessionHookDeps, session: SessionRecord) => {
  const sessionAnchors = session.anchors_json ?? [];
  const base = {
    projectId: session.project_id,
    sessionId: session.id,
    sessionStatus: session.status as SessionStatus,
    ...(session.original_session_id && { originalSessionId: session.original_session_id }),
    ...(sessionAnchors.length > 0 && { anchors: sessionAnchors }),
  };

  const workspace = await deps.workspaceSessionService.getWorkspaceBySessionId(session.id);
  if (!workspace) return base;
  const location = await resolveWorkspaceLocation(deps, workspace);

  return {
    ...base,
    workspace: { ...workspace, root_path: location?.root ?? null },
    workspaceId: workspace.id,
    workspaceDir: workspace.root_path ?? undefined,
    branch: workspace.branch ?? undefined,
    anchors: [...sessionAnchors, ...((workspace.anchors_json ?? []) as ResourceAnchor[])],
  };
};

export const fireSessionLifecycleEvent = (
  deps: SessionHookDeps,
  event: EventRef<SessionLifecyclePayload>,
  session: SessionRecord,
  signal: AbortSignal,
) => {
  return (async () => {
    let payload: SessionLifecyclePayload;
    try {
      await waitForWorkspaceReady(deps, session.id, { signal });
      payload = (await resolveSessionLifecyclePayload(deps, session)) as SessionLifecyclePayload;
    } catch {
      if (signal.aborted) return;
      payload = { projectId: session.project_id, sessionId: session.id, sessionStatus: session.status };
    }

    if (signal.aborted) return;
    await fireExtensionEvent(deps, session.project_id, event, payload);
  })().catch((err) => {
    apiLogger.warn(
      { err, event: "extension.event.dispatch_failed", event_id: event.id, project_id: session.project_id },
      "Extension event dispatch failed",
    );
  });
};
