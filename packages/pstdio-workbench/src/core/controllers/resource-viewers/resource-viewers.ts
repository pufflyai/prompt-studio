import type {
  NavigationTargetViewer,
  PlacementIdentity,
  ResourceRef,
  ViewLocation,
} from "pstdio-api-contracts/extension-kernel";
import { getActivePlacement } from "../../registries/layout/layout-operations";
import { isPlacementEligibleForRegion } from "../../registries/layout/panel-widget-eligibility";
import type { NavigationInvocationContext } from "../../registries/navigation/navigation-registry";
import { isPageContent, PAGE_MAIN_SLOT_ID } from "../../registries/pages/page-main";
import { hasResourceReopenAuthority } from "../../registries/resources/resource-reopen";
import { resourceMatchesConstraint } from "../../shared/contributions/reference-id";
import { batchWorkbenchChanges } from "../../shared/store/workbench-batch";
import { revealPanelRegion } from "../../workbench-core-navigation";
import type { WorkbenchCore } from "../../workbench-core-types";
import { isFullscreenRegionFocusable } from "../fullscreen/main-fullscreen";
import { pageLocationTarget } from "../page-location/page-location-target";
import { requirePanelOpen } from "../shell/panel-open-policy";
import {
  type DisplayedResourceViewer,
  displayedResourceViewers,
  findDisplayedResource,
  resourceViewerBinding,
  resourceViewerConstraint,
  sameViewer,
  viewerResourceKey,
} from "./displayed-viewers";
import { replaceMainViewerTab } from "./replace-main-viewer-tab";
import { captureRetainedViewer, retainedViewerSource } from "./retained-viewer-source";
import { createViewerCaptures } from "./viewer-captures";
import { replaceViewerHost } from "./viewer-host-continuity";
import { captureViewerMenuHosts } from "./viewer-menu-host-continuity";
import { navigatePanelViewer } from "./viewer-panel-navigation";
import { currentViewerSource } from "./viewer-source";
import { viewerTargetBinding } from "./viewer-target-binding";

export interface WorkbenchViewerController {
  captureContext(identity?: PlacementIdentity): NavigationInvocationContext;
  /** A mounted frame may read from its retained page after that page leaves the layout. */
  captureDataContext(identity?: PlacementIdentity): NavigationInvocationContext & { isViewerParked?(): boolean };
  isViewerPresented(identity: PlacementIdentity): boolean;
  /** A bridge must reconnect when a visible placement is reopened with the same identity. */
  getOpenGeneration(identity: PlacementIdentity): number | undefined;
  getDataGeneration(identity: PlacementIdentity): number | undefined;
  capture(
    identity: PlacementIdentity,
  ): ((request: Omit<NavigationTargetViewer, "kind" | "from">) => "changed" | "focused" | "stale") | undefined;
  refreshReference(resource: ResourceRef, location: ViewLocation): boolean;
  focusResource(resource: ResourceRef, location?: ViewLocation): boolean;
  change(
    identity: PlacementIdentity,
    request: Omit<NavigationTargetViewer, "kind">,
    context?: NavigationInvocationContext,
  ): "changed" | "focused" | "stale";
}
export { restorePageLocation } from "./restore-page-location";

const validateViewerFocus = (core: WorkbenchCore, viewer: DisplayedResourceViewer) => {
  if (core.pages.getContent()?.widgetId !== viewer.widget.widgetId)
    requirePanelOpen(core, viewer.region, { identity: viewer.identity });
};
const focusViewer = (core: WorkbenchCore, viewer: DisplayedResourceViewer) => {
  const content = core.pages.getContent();
  if (content?.widgetId !== viewer.widget.widgetId) {
    requirePanelOpen(core, viewer.region, { identity: viewer.identity });
    revealPanelRegion(core, viewer.region);
    core.layout.activatePanel(viewer.widget.widgetId);
  }
  core.focus.setActiveRegion(viewer.region);
};
const updateViewerReference = (
  core: WorkbenchCore,
  viewer: DisplayedResourceViewer,
  resource: ResourceRef,
  location: ViewLocation,
) => {
  const identity = viewer.identity;
  if (identity.kind === "mode") core.modePlacements.updatePlacement(identity, { resource, location });
  else if (identity.kind === "shell") core.shellPlacements.updatePlacement(identity, { resource, location });
  else if (core.pages.getContent()?.widgetId === viewer.widget.widgetId) {
    const current = core.pages.store.getState().location!;
    const result = core.pageLocations.select({
      ...current,
      resource,
      section: location.section,
      position: location.position,
    });
    if (!result.ok) throw new Error(result.diagnostic.message);
  } else
    core.pages.refreshPlacement(identity, {
      resource,
      section: location.section,
      position: location.position,
      pageContext: location.pageContext,
    });
};
type ViewerChange = Omit<NavigationTargetViewer, "kind">;
type ViewerSource = Omit<DisplayedResourceViewer, "resource"> & { resource?: ResourceRef };
const validateMainPage = (core: WorkbenchCore, request: ViewerChange) => {
  const state = core.pages.store.getState();
  const page = request.page ?? state.location!.page;
  const declaration = core.pages
    .listPages()
    .find((candidate) => candidate.ref.id === page.id && candidate.ref.extensionId === page.extensionId);
  if (
    !declaration ||
    declaration.modeId !== state.activeModeId ||
    !declaration.resource ||
    !resourceMatchesConstraint(declaration.resource, request.resource)
  )
    throw new Error("Viewer replacement requires a resource page in the current mode");
  return page;
};
const replaceMainResource = (core: WorkbenchCore, request: ViewerChange) => {
  const source = core.pages.getContent();
  const transferMenus = captureViewerMenuHosts(core, source);
  const page = validateMainPage(core, request);
  const current = core.pages.store.getState().location!;
  const samePage = current.page.id === page.id && current.page.extensionId === page.extensionId;
  const selected = core.layout.getLayout().activeWidgetId;
  const region = core.focus.getActiveRegion();
  const result = core.pageLocations.navigate({
    ...(samePage ? pageLocationTarget(current) : { kind: "page" as const }),
    page,
    resource: request.resource,
    section: request.section,
    position: request.position,
  });
  if (!result.ok) throw new Error(result.diagnostic.message);
  if (request.operation === "replace") {
    replaceViewerHost(core, source, core.pages.getContent());
    transferMenus(core.pages.getContent());
  }
  if (request.operation === "replace" && region && region !== "main") {
    if (selected) core.layout.activatePanel(selected);
    core.focus.setActiveRegion(region);
  }
};
const validateViewerChange = (core: WorkbenchCore, identity: PlacementIdentity, request: ViewerChange) => {
  const item = resourceViewerBinding(core, identity);
  const page = identity.kind === "page" ? core.pages.getPage(identity.pageId) : undefined;
  const content = isPageContent(page, identity);
  const hinted =
    request.page &&
    core.pages
      .listPages()
      .find((page) => page.ref.id === request.page!.id && page.ref.extensionId === request.page!.extensionId);
  const compatibleHint =
    hinted &&
    hinted.modeId === core.modes.getActiveModeId() &&
    hinted.main.kind === "view" &&
    hinted.resource &&
    resourceMatchesConstraint(hinted.resource, request.resource);
  const landingChange = request.page && !request.from && (content || (item?.kind === "view" && compatibleHint));
  if (item?.kind !== "binding" && !landingChange) throw new Error("Only a resource viewer can switch resources");
  if (request.page && !content && !compatibleHint)
    throw new Error("Viewer page hint must name a compatible resource page");
  if (!request.page && item?.kind === "binding" && !resourceMatchesConstraint(item.binding, request.resource))
    throw new Error("Viewer does not accept this resource kind");
  if (content) validateMainPage(core, request);
  return content;
};
const consumeMainDraft = (core: WorkbenchCore) => {
  const state = core.pages.store.getState();
  if (!state.location?.resource) return;
  const page = state.pages[state.activePageId!];
  const { resource: _resource, section: _section, position: _position, ...location } = state.location!;
  const landing = page?.main.empty ? location : location.parent;
  if (!landing) throw new Error("The Main viewer does not have a landing page");
  const result = core.pageLocations.replay(landing);
  if (!result.ok) throw new Error(result.diagnostic.message);
};
const reuseExistingViewer = (
  core: WorkbenchCore,
  viewer: ViewerSource,
  existing: DisplayedResourceViewer,
  request: ViewerChange,
  content: boolean,
) => {
  const selected =
    core.focus.getActiveRegion() === viewer.region &&
    (content || core.layout.getLayout().regions[viewer.region].activeWidgetId === viewer.widget.widgetId);
  if (request.operation === "switch" || selected) validateViewerFocus(core, existing);
  return batchWorkbenchChanges(() => {
    updateViewerReference(core, existing, request.resource, request);
    if (request.operation === "switch") return focusViewer(core, existing);
    if (content) consumeMainDraft(core);
    else core.closePlacement(viewer.identity);
    if (selected) focusViewer(core, existing);
  });
};
const updateViewerResource = (core: WorkbenchCore, viewer: ViewerSource, request: ViewerChange, content: boolean) => {
  const identity = viewer.identity;
  if (
    !content &&
    resourceViewerBinding(core, identity)?.kind === "view" &&
    request.page &&
    navigatePanelViewer(core, viewer, request)
  )
    return;
  if (content) replaceMainResource(core, request);
  else if (identity.kind === "page" && identity.slotId === PAGE_MAIN_SLOT_ID && viewer.region === "main")
    replaceMainViewerTab(core, { ...viewer, identity }, request);
  else if (identity.kind === "mode")
    core.modePlacements.updatePlacement(identity, {
      resource: request.resource,
      title: request.resource.label,
      location: request,
    });
  else if (identity.kind === "shell")
    core.shellPlacements.updatePlacement(identity, {
      resource: request.resource,
      title: request.resource.label,
      location: request,
    });
  else updateViewerReference(core, { ...viewer, resource: request.resource }, request.resource, request);
  if (request.operation !== "switch") return;
  const next =
    displayedResourceViewers(core).find((candidate) => sameViewer(candidate.identity, identity)) ??
    findDisplayedResource(core, request.resource);
  if (next) focusViewer(core, next);
};
const viewerInvocationCurrent = (core: WorkbenchCore, request: ViewerChange, context?: NavigationInvocationContext) => {
  if (context?.isViewerCurrent?.() === false) return false;
  if (context?.projectId && context.projectId !== core.pages.store.getState().projectId) return false;
  if (context?.removalVersion !== undefined && core.resources.wasRemovedSince(request.resource, context.removalVersion))
    return false;
  if (request.resource.projectId && request.resource.projectId !== core.pages.store.getState().projectId) return false;
  return true;
};

export const createWorkbenchViewerController = (resolveCore: () => WorkbenchCore) => {
  const openSource = (core: WorkbenchCore, identity: PlacementIdentity) =>
    currentViewerSource(core, identity) ?? retainedViewerSource(core, identity);
  const captures = createViewerCaptures(resolveCore, openSource);
  const dataCaptures = createViewerCaptures(resolveCore, (core, identity) => {
    const source = currentViewerSource(core, identity);
    if (!source) return undefined;
    const { resource } = source;
    const removalVersion = core.resources.getRemovalVersion();
    return {
      resource,
      isResourceCurrent: resource && (() => !core.resources.wasRemovedSince(resource, removalVersion)),
      resourceReopened: resource && hasResourceReopenAuthority(core.resources, resource),
      ...captureRetainedViewer(core, source),
    };
  });
  const captureContext = (capture: typeof captures.capture, identity?: PlacementIdentity) => {
    const core = resolveCore();
    const lease = identity && capture(identity);
    return {
      viewer: identity,
      projectId: core.pages.store.getState().projectId,
      removalVersion: core.resources.getRemovalVersion(),
      ...(identity ? { isViewerCurrent: lease?.isCurrent ?? (() => false), isViewerParked: lease?.isParked } : {}),
    };
  };
  const controller: WorkbenchViewerController = {
    captureContext: (identity) => captureContext(captures.capture, identity),
    captureDataContext(identity) {
      const context = captureContext(dataCaptures.capture, identity);
      return identity ? context : { ...context, isViewerCurrent: dataCaptures.captureProject() };
    },
    isViewerPresented(identity) {
      const core = resolveCore();
      const source = currentViewerSource(core, identity);
      if (!core.activation.isActive() || !source) return false;
      const open = isFullscreenRegionFocusable(core, source.region) ?? core.shell.getPanelPolicy(source.region).open;
      if (!open) return false;
      if (core.pages.getContent()?.widgetId === source.widget.widgetId) return true;
      const region = core.layout.getLayout().regions[source.region];
      const widgets = region.widgets.filter((placement) =>
        isPlacementEligibleForRegion(core, source.region, placement),
      );
      return getActivePlacement({ ...region, widgets })?.widgetId === source.widget.widgetId;
    },
    getOpenGeneration(identity) {
      return captures.capture(identity)?.generation;
    },
    getDataGeneration(identity) {
      return dataCaptures.capture(identity)?.generation;
    },
    capture(identity) {
      const core = resolveCore();
      const source = currentViewerSource(core, identity);
      if (!source) return undefined;
      const context = controller.captureContext(identity);
      return (request) => controller.change(identity, { ...request, from: source.resource }, context);
    },
    refreshReference(resource, location) {
      const core = resolveCore();
      const viewer = findDisplayedResource(core, resource);
      if (!viewer) return false;
      updateViewerReference(core, viewer, resource, location);
      return true;
    },
    focusResource(resource, location) {
      const core = resolveCore();
      const viewer = findDisplayedResource(core, resource);
      if (!viewer) return false;
      validateViewerFocus(core, viewer);
      batchWorkbenchChanges(() => {
        if (location) updateViewerReference(core, viewer, resource, location);
        focusViewer(core, viewer);
      });
      return true;
    },
    change(identity, request, context) {
      const core = resolveCore();
      if (!viewerInvocationCurrent(core, request, context)) return "stale";
      const viewer = currentViewerSource(core, identity);
      const currentKey = viewer?.resource ? viewerResourceKey(core, viewer.resource, viewer.identity) : undefined;
      const expectedKey = request.from
        ? viewerResourceKey(core, request.from, viewer?.identity ?? identity)
        : undefined;
      if (!viewer || currentKey !== expectedKey) return "stale";
      identity = viewer.identity;
      const content = validateViewerChange(core, identity, request);
      const targetBinding = request.page
        ? viewerTargetBinding(core, { kind: "page", page: request.page })
        : resourceViewerConstraint(core, identity);
      if (!request.page && currentKey === core.pages.resourceReferenceKey(request.resource, targetBinding)) {
        return batchWorkbenchChanges(() => {
          updateViewerReference(core, { ...viewer, resource: request.resource }, request.resource, request);
          if (request.operation === "switch") focusViewer(core, { ...viewer, resource: request.resource });
          return "changed" as const;
        });
      }
      const existing = findDisplayedResource(core, request.resource, identity, targetBinding);
      if (existing) {
        if (request.operation === "switch")
          return batchWorkbenchChanges(() => {
            if (content || !navigatePanelViewer(core, viewer, request))
              updateViewerResource(core, viewer, request, content);
            return "changed" as const;
          });
        reuseExistingViewer(core, viewer, existing, request, content);
        return "focused";
      }
      return batchWorkbenchChanges(() => {
        updateViewerResource(core, viewer, request, content);
        if (request.operation === "replace") context?.onViewerReplace?.(request.resource);
        return "changed" as const;
      });
    },
  };
  return {
    controller,
    dispose() {
      captures.dispose();
      dataCaptures.dispose();
    },
  };
};
