import type { PageLocation, ResourceRef } from "@pstdio/sdk/extensions";
import type { WorkbenchWidgetPlacement } from "../../registries/layout/layout-types";
import type { PlacementIdentity } from "../../registries/layout/placement-identity";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import { getWorkbenchPageRegistryInternals } from "../../registries/pages/page-registry-internals";
import { isPageStateOf, pageStateKey } from "../../registries/pages/page-state-key";
import type { WorkbenchCore } from "../../workbench-core-types";
import { captureCachedWorkbenchPlacement } from "../page-runtime/workbench-layout-context";
import { sameViewer, viewerResourceKey } from "./displayed-viewers";
import type { currentViewerSource } from "./viewer-source";

type PageViewer = Extract<PlacementIdentity, { kind: "page" }>;

/** The resource of a page keeps its authority while another page is visible. */
export const retainedViewerSource = (core: WorkbenchCore, identity: PlacementIdentity) => {
  if (identity.kind !== "page") return undefined;
  return Object.entries(core.pages.store.getState().pageStates).find(
    ([key, content]) =>
      content.resource && isPageStateOf(identity.pageId, key) && content.instanceKey === identity.instanceKey,
  )?.[1];
};

/** A contextual page can have the same content identity in several page states. */
const captureRetainedPageViewer = (
  core: WorkbenchCore,
  identity: PageViewer,
  location: PageLocation | undefined,
  resource: ResourceRef | undefined,
) => {
  const page = core.pages.getPage(identity.pageId);
  if (!page?.view) return;
  const key = pageStateKey(page, location, getWorkbenchPageRegistryInternals(core.pages).resources);
  const resourceKey = resource && viewerResourceKey(core, resource, identity);
  return {
    owner: { placement: placementIdentityKey(identity), key },
    isRetained() {
      if (core.pages.getPage(identity.pageId) !== page) return false;
      const content = core.pages.store.getState().pageStates[key];
      return (
        content?.instanceKey === identity.instanceKey &&
        (content.resource && viewerResourceKey(core, content.resource, identity)) === resourceKey
      );
    },
  };
};

export const captureRetainedViewer = (
  core: WorkbenchCore,
  source: NonNullable<ReturnType<typeof currentViewerSource>>,
) => {
  const { identity, resource, widget, region } = source;
  if (widget.tabRetention === "preview") return;
  if (identity.kind === "page") return captureRetainedPageViewer(core, identity, widget.pageOwnerLocation, resource);

  const cached = captureCachedWorkbenchPlacement(core, region, widget.widgetId);
  if (!cached) return;
  const modePlacement =
    identity.kind === "mode" &&
    core.modePlacements.listPlacements(identity.modeId).find((p) => p.id === identity.placementId);
  const shellPlacement = identity.kind === "shell" && core.shellPlacements.getPlacement(identity.placementId);
  if (!modePlacement && !shellPlacement) return;
  const sourceKey = resource && viewerResourceKey(core, resource, identity);
  return {
    mayPark: cached.isLeavingOwner,
    isRetained() {
      if (modePlacement && core.modePlacements.getPlacement(modePlacement.ref) !== modePlacement) return false;
      if (shellPlacement && core.shellPlacements.getPlacement(shellPlacement.id) !== shellPlacement) return false;
      const placement = cached.getPlacement();
      return (
        placement?.placementIdentity !== undefined &&
        sameViewer(placement.placementIdentity, identity) &&
        placement.viewId === widget.viewId &&
        (placement.resource && viewerResourceKey(core, placement.resource, identity)) === sourceKey
      );
    },
  };
};

// Page content has no tab in getOpenPlacementIds while another page is visible.
export const isRetainedPageContent = (core: WorkbenchCore, placement: WorkbenchWidgetPlacement) => {
  const identity = placement.placementIdentity;
  return (
    identity?.kind === "page" &&
    captureRetainedPageViewer(core, identity, placement.pageOwnerLocation, placement.resource)?.isRetained() === true
  );
};
