import type { PlacementIdentity } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "../../model";
import { presentedWidgetId } from "../../model/controllers/resource-viewers/presented-widget";
import { currentViewerSource } from "../../model/controllers/resource-viewers/viewer-source";
import { isPlacementEligibleForRegion } from "../../model/registries/layout/panel-widget-eligibility";
import { setPlacementUnsavedChanges } from "../../model/registries/layout/placement-unsaved-changes";
import { isWorkbenchRetiring } from "../../model/workbench-required-work";
import { toWorkbenchNavigationTarget } from "../host/extension-navigation-target";
import type { ExtensionWebviewHostAdapters } from "./extension-webview-host-adapters";
import { createExtensionWebviewHostCapabilities } from "./extension-webview-host-capabilities";
import { updateOverlayPageParams } from "./overlay-page-params";
import { updatePortablePageParams } from "./portable-page-params";
import {
  captureWebviewPresentation,
  isWebviewViewerPresented,
  type WebviewFrameVisibility,
  waitForWebviewViewer,
} from "./wait-for-webview-viewer";
import { createWorkbenchEditingSessionAdapter } from "./webview-editing-adapter";
import { createWebviewPreferenceQueries } from "./webview-preference-queries";
import { createWebviewPreferencesAdapter, type WebviewOwnedPreferences } from "./webview-preferences-capability";
import { createWebviewResourceActionRegistrations } from "./webview-resource-action-registrations";
import { createWebviewResourceActions } from "./webview-resource-actions";
import { createWorkbenchTextEditingAdapter, type WorkbenchTextEditingInput } from "./webview-text-editing";

interface CreateWorkbenchWebviewHostAdaptersInput extends WorkbenchTextEditingInput {
  extensionId?: string;
  ownedPreferences?: WebviewOwnedPreferences;
  queryAuthority?: { id: string; assertCurrent(): void };
  warn?: (message: string) => void;
  isBackgroundRead?(commandId: string): boolean;
  frameVisibility?: WebviewFrameVisibility;
  executeCommand?: ExtensionWebviewHostAdapters["executeCommand"];
}

const canReplaceInactiveViewer = (workbench: WorkbenchCore, identity?: PlacementIdentity) => {
  const viewer = identity && currentViewerSource(workbench, identity);
  if (!viewer || !isPlacementEligibleForRegion(workbench, viewer.region, viewer.widget)) return false;
  const selected = workbench.layout.getActivePanel(viewer.region)?.instanceId;
  return (
    selected !== undefined &&
    selected !== viewer.widget.widgetId &&
    selected === presentedWidgetId(workbench, viewer.region)
  );
};

export const createWorkbenchWebviewHostAdapters = (input: CreateWorkbenchWebviewHostAdaptersInput) => {
  const { workbench, placement, extensionId, projectId, hostEvents, frameVisibility } = input;
  const identity = placement?.placementIdentity;
  const captured = workbench.viewers.captureContext(identity);
  const invokingProjectId = projectId ?? captured.projectId;
  const data = workbench.viewers.captureDataContext(identity);
  const overlayCurrent = placement && workbench.overlays.captureInvocation(placement.instanceId);
  const invocation = {
    ...captured,
    isViewerCurrent: () => captured.isViewerCurrent?.() !== false && overlayCurrent?.() !== false,
  };
  const commandInvocation = {
    ...invocation,
    onNavigationCommit:
      overlayCurrent && placement?.pageContext
        ? () => {
            if (overlayCurrent()) workbench.overlays.closeOverlay(placement.instanceId);
          }
        : undefined,
  };
  const requireCurrentViewer = (isCurrent = invocation.isViewerCurrent) => {
    if (projectId && projectId !== workbench.pages.store.getState().projectId)
      throw new Error("The calling view belongs to another project");
    if (!isCurrent()) throw new Error("The calling viewer is no longer open");
  };
  const isOverlay = () =>
    workbench.layout.getLayout().regions.overlay.widgets.some((widget) => widget.widgetId === placement?.instanceId);
  const resourceActions = createWebviewResourceActions(workbench, projectId, hostEvents, placement?.placementIdentity);
  const editing = createWorkbenchEditingSessionAdapter(input);
  const executeCaptured: NonNullable<ExtensionWebviewHostAdapters["executeCommand"]> = async (
    request,
    signal,
    context = commandInvocation,
  ) => {
    // Accepted persistence keeps its captured project/resource; late UI navigation still checks the original viewer.
    if (input.executeCommand)
      return input.executeCommand(request, signal, {
        ...context,
        isViewerCurrent: context.isViewerCurrent ?? invocation.isViewerCurrent,
      });
    return {
      outcome: {
        ok: true,
        status: "success",
        value: await workbench.commands.executeCommand(request.commandId, request.params, {
          resource: request.resource ?? placement?.resource,
          placement: placement?.placementIdentity,
          projectId,
          signal,
          removalVersion: context.removalVersion,
          isViewerCurrent: context.isViewerCurrent,
        }),
      },
    };
  };
  const preferences = createWebviewPreferencesAdapter(input);
  const preferenceQueries =
    hostEvents && extensionId
      ? createWebviewPreferenceQueries({
          workbench,
          extensionId,
          projectId,
          events: hostEvents,
          identity: input.ownedPreferences?.identity,
          authority: input.queryAuthority,
          preferences,
        })
      : undefined;
  return {
    preferenceQueries,
    registerResourceAction: createWebviewResourceActionRegistrations(input, requireCurrentViewer),
    resourceActions: async (request) => {
      requireCurrentViewer();
      return resourceActions(request);
    },
    hostEvents,
    textEditing: createWorkbenchTextEditingAdapter(input),
    editing: editing && {
      request(request, execute) {
        if (request.operation !== "close" && !isWorkbenchRetiring(workbench)) requireCurrentViewer();
        return editing.request(request, execute);
      },
    },
    executeEditingCommand: (request, signal) =>
      executeCaptured(request, signal, { ...invocation, isViewerCurrent: undefined }),
    executeCommand: async (request, signal) => {
      const isFrameCurrent = hostEvents?.captureConnection();
      const isRetained = () =>
        !isWorkbenchRetiring(workbench) &&
        invokingProjectId === workbench.pages.store.getState().projectId &&
        isFrameCurrent?.() !== false &&
        data.isViewerCurrent?.() !== false &&
        overlayCurrent?.() !== false;
      if (input.isBackgroundRead?.(request.commandId)) {
        requireCurrentViewer(isRetained);
        return executeCaptured(request, signal, { ...commandInvocation, isViewerCurrent: isRetained });
      }
      const isInLayout = () => isRetained() && data.isViewerParked?.() !== true;
      const isForegroundCurrent = () => invocation.isViewerCurrent() && (!input.isBackgroundRead || isInLayout());
      if (input.isBackgroundRead && identity && signal && !isForegroundCurrent()) {
        requireCurrentViewer(isRetained);
        do {
          await waitForWebviewViewer(workbench, identity, isRetained, signal, frameVisibility);
          signal.throwIfAborted();
        } while (!isWebviewViewerPresented(workbench, identity, frameVisibility));
        const resumed = workbench.viewers.captureContext(identity);
        const presentation = captureWebviewPresentation(workbench, identity);
        const isFramePresented = frameVisibility?.capture();
        const isCurrent = () =>
          isInLayout() &&
          resumed.isViewerCurrent?.() === true &&
          presentation.isCurrent() &&
          isFramePresented?.() !== false;
        signal.addEventListener("abort", presentation.dispose, { once: true });
        try {
          signal.throwIfAborted();
          requireCurrentViewer(isCurrent);
          return await executeCaptured(request, signal, { ...commandInvocation, isViewerCurrent: isCurrent });
        } finally {
          signal.removeEventListener("abort", presentation.dispose);
          presentation.dispose();
        }
      }
      requireCurrentViewer(isForegroundCurrent);
      return executeCaptured(request, signal, { ...commandInvocation, isViewerCurrent: isForegroundCurrent });
    },
    placement:
      placement && (placement.placementIdentity || isOverlay())
        ? {
            close: () => {
              requireCurrentViewer();
              if (placement.placementIdentity) return workbench.closePlacement(placement.placementIdentity);
              if (!isOverlay()) throw new Error("The calling viewer is no longer open");
              workbench.overlays.closeOverlay(placement.instanceId);
            },
            // The connected editor supplies the tab; the guest cannot name another placement or resource.
            setUnsavedChanges: hostEvents
              ? (unsaved) => {
                  if (unsaved) requireCurrentViewer();
                  setPlacementUnsavedChanges(workbench, {
                    widgetId: placement.instanceId,
                    resource: placement.resource,
                    connection: hostEvents,
                    unsaved,
                  });
                }
              : undefined,
          }
        : undefined,
    pageParams: {
      update: (patch) => {
        requireCurrentViewer();
        if (placement?.pageContext && isOverlay())
          return updateOverlayPageParams(workbench, placement, extensionId, patch);
        const portable = placement && updatePortablePageParams(workbench, placement, extensionId, patch);
        if (portable) return portable;
        const state = workbench.pages.store.getState();
        if (!state.location) throw new Error("page_params_no_page");
        if (!extensionId || extensionId !== state.location.page.extensionId) throw new Error("page_params_not_owner");
        return workbench.pageLocations.updateParams(patch);
      },
    },
    navigation: {
      open: (target) => {
        if (overlayCurrent?.() === false) throw new Error("The calling viewer is no longer open");
        const replaceInPlace = target.kind === "viewer" && target.operation === "replace" && !target.page;
        return workbench.navigation.openTarget(toWorkbenchNavigationTarget(target, { extensionId, projectId }), {
          ...invocation,
          isViewerCurrent: () =>
            invocation.isViewerCurrent() &&
            data.isViewerCurrent?.() !== false &&
            workbench.activation.isActive() &&
            ((replaceInPlace && canReplaceInactiveViewer(workbench, identity)) ||
              (frameVisibility?.isVisible() !== false && (!identity || workbench.viewers.isViewerPresented(identity)))),
          projectId: projectId ?? invocation.projectId,
        });
      },
    },
    notifications: {
      show: (notice) => {
        if (notice.type === "error") {
          workbench.notifications.captureActionError(
            notice.title ?? "Extension action",
            placement?.instanceId,
          )(new Error(notice.message));
          return;
        }
        workbench.notifications.show({
          level: notice.type,
          metadata: notice.metadata,
          title: notice.title ?? notice.message,
          message: notice.title === undefined ? undefined : notice.message,
        });
      },
    },
    preferences: preferenceQueries ? { ...preferences, set: preferenceQueries.set } : preferences,
    terminal: workbench.terminal,
  } satisfies ExtensionWebviewHostAdapters;
};

export const createWorkbenchWebviewHostCapabilities = (input: CreateWorkbenchWebviewHostAdaptersInput) =>
  createExtensionWebviewHostCapabilities(
    createWorkbenchWebviewHostAdapters(input),
    JSON.stringify([
      input.projectId ?? input.workbench.pages.store.getState().projectId,
      input.extensionId,
      input.webviewId ?? input.placement?.viewId,
      input.placement?.instanceId,
    ]),
  );
