import type { PageLocation, PlacementIdentity, ResourceRef } from "@pstdio/sdk/extensions";
import type { WorkbenchWidgetPlacement } from "../../registries/layout/layout-types";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import { isPageContent, pageSlots } from "../../registries/pages/page-main";
import { getWorkbenchPageRegistryInternals } from "../../registries/pages/page-registry-internals";
import { pageStateKey } from "../../registries/pages/page-state-key";
import type { WorkbenchCore } from "../../workbench-core-types";
import { captureCachedWorkbenchPlacement } from "../page-runtime/workbench-layout-context";
import { sameViewer, viewerResourceKey } from "./displayed-viewers";
import type { currentViewerSource } from "./viewer-source";

type PageViewer = Extract<PlacementIdentity, { kind: "page" }>;

const pageViewerStates = (core: WorkbenchCore, identity: PageViewer) =>
  Object.entries(core.pages.store.getState().pageStates).filter(
    ([key]) => key === identity.pageId || key.startsWith(`${identity.pageId}|`),
  );

/** Pinned page viewers keep their authority while their page's layout is cached. */
export const retainedViewerSource = (core: WorkbenchCore, identity: PlacementIdentity) => {
  if (identity.kind !== "page") return undefined;
  return pageViewerStates(core, identity)
    .flatMap(([, page]) => page.resourceInstances[identity.slotId] ?? [])
    .find((entry) => entry.instanceKey === identity.instanceKey);
};

/** A contextual slot can have the same placement identity in several page states. */
const captureRetainedPageViewer = (
  core: WorkbenchCore,
  identity: PageViewer,
  location: PageLocation | undefined,
  resource: ResourceRef | undefined,
) => {
  const page = core.pages.getPage(identity.pageId);
  const slot = page && pageSlots(page).find((candidate) => candidate.id === identity.slotId);
  if (!page || !slot) return;
  const key = pageStateKey(page, location, getWorkbenchPageRegistryInternals(core.pages).resources);
  const resourceKey = resource && viewerResourceKey(core, resource, identity);
  return {
    owner: { placement: placementIdentityKey(identity), key },
    isRetained() {
      if (core.pages.getPage(identity.pageId) !== page) return false;
      const owner = core.pages.store.getState().pageStates[key];
      if (slot.item.kind === "view") return owner?.openStaticSlotIds.includes(identity.slotId) === true;
      return (
        owner?.resourceInstances[identity.slotId]?.some(
          (instance) =>
            instance.instanceKey === identity.instanceKey &&
            viewerResourceKey(core, instance.resource, identity) === resourceKey,
        ) === true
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

// A standalone page has no tab in getOpenPlacementIds while another page is visible.
export const isRetainedPageContent = (core: WorkbenchCore, placement: WorkbenchWidgetPlacement) => {
  const identity = placement.placementIdentity;
  return (
    identity?.kind === "page" &&
    isPageContent(core.pages.getPage(identity.pageId), identity) &&
    captureRetainedPageViewer(core, identity, placement.pageOwnerLocation, placement.resource)?.isRetained() === true
  );
};
