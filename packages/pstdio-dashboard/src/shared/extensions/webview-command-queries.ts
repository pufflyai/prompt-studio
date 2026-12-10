import { type ResourceRef, type WebviewHostProps, workbenchCommands } from "@pstdio/sdk/extensions";
import type { WebviewCommandQueryRequest, WebviewCommandQuerySeed } from "pstdio-api-contracts/extension-kernel";
import type { HostEventPublisher } from "pstdio-extensions/bridge/host";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import type { RuntimeCollections } from "@/lib/sync/collections";
import {
  createExtensionSlot,
  createWebviewCommandQueryAdapter,
  isWebviewViewerPresented,
  type WebviewFrameVisibility,
  waitForWebviewViewer,
} from "@/workbench/public/extensions";
import type { WorkbenchCore, WorkbenchPanelInstance } from "@/workbench/public/index";
import { getRuntimePaintCache } from "./first-paint/runtime-paint-cache";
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
  const cache = getRuntimePaintCache(runtime);
  const { runtimeId: _runtimeId, ...authority } = queryScope ?? {};
  const cacheKey = JSON.stringify([
    "commands",
    authority,
    extensionId,
    input.extensionInstanceId,
    webviewId,
    input.slotKind,
    resource,
    input.source,
  ]);
  const save = cache.writer(projectId, cacheKey);
  const remembered = new Map<string, unknown>();
  const cached = () => (cache.get(projectId, cacheKey) as WebviewCommandQuerySeed[] | undefined) ?? [];
  return createWebviewCommandQueryAdapter({
    retention: {
      seeds: () =>
        cached()
          .filter((seed) => input.isBackgroundRead?.(seed.command.commandId))
          .map((seed) => ({
            ...seed,
            snapshot: { ...seed.snapshot, generation: 0, version: 0, stale: true, fetching: true },
          })),
      remember(seed) {
        const key = JSON.stringify(seed.command);
        if (remembered.get(key) === seed.snapshot) return;
        remembered.set(key, seed.snapshot);
        void cache.ready.then(() => {
          if (runtime.isDisposed() || queries.isDisposed() || !input.isBackgroundRead?.(seed.command.commandId)) return;
          save(
            [...cached().filter((entry) => JSON.stringify(entry.command) !== JSON.stringify(seed.command)), seed].slice(
              -128,
            ),
          );
        });
      },
    },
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
