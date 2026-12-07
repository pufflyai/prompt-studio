import { type ResourceRef, type WebviewHostProps, workbenchCommands } from "@pstdio/sdk/extensions";
import type { WebviewCommandQueryRequest } from "pstdio-api-contracts/extension-kernel";
import type { HostEventPublisher } from "pstdio-extensions/bridge/host";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import type { RuntimeCollections } from "@/lib/sync/collections";
import {
  isWebviewViewerPresented,
  type WebviewFrameVisibility,
  waitForWebviewViewer,
} from "../../workbench/extension-host/bridge/wait-for-webview-viewer";
import { createWebviewCommandQueryAdapter } from "../../workbench/extension-host/bridge/webview-command-queries";
import { createExtensionSlot } from "../../workbench/extension-host/host/workbench-extension-command";
import type { WorkbenchCore, WorkbenchPanelInstance } from "../../workbench/model";
import { createDashboardCommandQueryReader } from "./webview-command-query-reader";

export const createDashboardWebviewCommandQueries = (input: {
  runtime: RuntimeCollections;
  queryScope: WebviewHostProps["queryScope"];
  isBackgroundRead?(commandId: string): boolean;
  projectId: string;
  extensionId: string;
  extensionInstanceId?: string;
  webviewId: string;
  source: readonly unknown[];
  slotKind?: "panel" | "settings";
  resource?: ResourceRef;
  workbench?: WorkbenchCore;
  placement?: WorkbenchPanelInstance;
  frameVisibility?: WebviewFrameVisibility;
  events: HostEventPublisher;
}) => {
  const { runtime, projectId, extensionId, webviewId, workbench, resource, queryScope, frameVisibility } = input;
  const queries = getDashboardScopedQueries(runtime);
  const owner = JSON.stringify([
    queryScope,
    projectId,
    extensionId,
    input.extensionInstanceId,
    webviewId,
    input.slotKind,
    resource,
    input.source,
  ]);
  const identity = input.placement?.placementIdentity;
  const captured = workbench?.viewers.captureContext(identity);
  const data = workbench?.viewers.captureDataContext(identity);
  const slot = createExtensionSlot({
    id: webviewId,
    kind: input.slotKind ?? "panel",
    projectId,
    context: { panelId: webviewId },
  });
  const reader = createDashboardCommandQueryReader({ runtime, projectId, queryScope, resource, workbench, slot });
  const awaitingPresentation = new WeakSet<AbortSignal>();
  const retained = () => data?.isViewerCurrent?.() !== false;
  const canReadInBackground = (request: WebviewCommandQueryRequest, requireReadOnly?: true) =>
    requireReadOnly === true ||
    (request.operation !== "close" && request.command.commandId === workbenchCommands.recentResources.id);
  const hasViewerInLayout = () =>
    data?.isViewerParked?.() !== true &&
    (captured?.isViewerCurrent?.() !== false ||
      (identity !== undefined && workbench?.viewers.isViewerPresented(identity) === true));
  const assertProject = () => {
    reader.assertAuthority();
    if (workbench && workbench.pages.store.getState().projectId !== projectId)
      throw new Error("The calling viewer is no longer open");
  };
  return createWebviewCommandQueryAdapter({
    queries,
    owner,
    projectId,
    extensionId,
    events: input.events,
    workbench,
    frameVisibility,
    isBackgroundRead: input.isBackgroundRead,
    captureRead: reader.captureRead,
    prepare(request, signal, requireReadOnly) {
      assertProject();
      if (!workbench || !identity || !retained() || canReadInBackground(request, requireReadOnly)) return;
      // The viewer may return and leave again before a waiting request resumes.
      const needsPresentation =
        awaitingPresentation.has(signal) && !isWebviewViewerPresented(workbench, identity, frameVisibility);
      if (!needsPresentation && hasViewerInLayout()) return;
      awaitingPresentation.add(signal);
      return waitForWebviewViewer(workbench, identity, retained, signal, frameVisibility);
    },
    observeWhile(request, requireReadOnly) {
      if (!identity || canReadInBackground(request, requireReadOnly)) return;
      // Calls made through a still-open inactive tab keep their existing admission.
      let needsFrame = !hasViewerInLayout() || frameVisibility?.isVisible() !== false;
      return () => {
        const inLayout = hasViewerInLayout();
        if (!inLayout) needsFrame = true;
        return inLayout && (!needsFrame || frameVisibility?.isVisible() !== false);
      };
    },
    requireCurrent() {
      assertProject();
      if (!retained()) throw new Error("The calling viewer is no longer open");
    },
  });
};
