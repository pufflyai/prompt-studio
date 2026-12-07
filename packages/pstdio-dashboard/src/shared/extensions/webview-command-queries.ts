import { type ResourceRef, type WebviewHostProps, workbenchCommands } from "@pstdio/sdk/extensions";
import type { WorkbenchCore, WorkbenchPanelInstance } from "@pstdio/workbench";
import {
  createExtensionSlot,
  createWebviewCommandQueryAdapter,
  waitForWebviewViewer,
} from "@pstdio/workbench/extensions";
import type { WebviewCommandQueryRequest } from "pstdio-api-contracts/extension-kernel";
import type { HostEventPublisher } from "pstdio-extensions/bridge/host";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import type { RuntimeCollections } from "@/lib/sync/collections";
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
  events: HostEventPublisher;
}) => {
  const { runtime, projectId, extensionId, webviewId, workbench, resource, queryScope } = input;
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
    isBackgroundRead: input.isBackgroundRead,
    captureRead: reader.captureRead,
    prepare(request, signal, requireReadOnly) {
      assertProject();
      if (!workbench || !identity || !retained() || canReadInBackground(request, requireReadOnly)) return;
      // The viewer may return and leave again before a waiting request resumes.
      const needsPresentation = awaitingPresentation.has(signal) && !workbench.viewers.isViewerPresented(identity);
      if (!needsPresentation && hasViewerInLayout()) return;
      awaitingPresentation.add(signal);
      return waitForWebviewViewer(workbench, identity, retained, signal);
    },
    observeWhile(request, requireReadOnly) {
      if (identity && !canReadInBackground(request, requireReadOnly)) return hasViewerInLayout;
    },
    requireCurrent() {
      assertProject();
      if (!retained()) throw new Error("The calling viewer is no longer open");
    },
  });
};
