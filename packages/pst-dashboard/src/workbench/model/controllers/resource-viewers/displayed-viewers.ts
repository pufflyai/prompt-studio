import type { ResourceConstraint, ResourceRef } from "@pstdio/sdk/extensions";
import type { WorkbenchPanelRegion, WorkbenchWidgetPlacement } from "../../registries/layout/layout-types";
import type { PlacementIdentity } from "../../registries/layout/placement-identity";
import { placementIdentityKey } from "../../registries/layout/placement-reconciliation";
import type { WorkbenchCore } from "../../workbench-core-types";

export const resourceViewerBinding = (core: WorkbenchCore, identity: PlacementIdentity) => {
  if (identity.kind === "mode")
    return core.modePlacements.listPlacements().find((panel) => panel.id === identity.placementId)?.item;
  if (identity.kind === "shell") return core.shellPlacements.getPlacement(identity.placementId)?.item;
  const page = core.pages.getPage(identity.pageId);
  return page?.view && page.resource
    ? { kind: "binding" as const, binding: { ...page.resource, view: page.view } }
    : undefined;
};
export const resourceViewerConstraint = (core: WorkbenchCore, identity: PlacementIdentity) => {
  const item = resourceViewerBinding(core, identity);
  return item?.kind === "binding" ? item.binding : undefined;
};
export const viewerResourceKey = (core: WorkbenchCore, resource: ResourceRef, identity: PlacementIdentity) =>
  core.pages.resourceReferenceKey(resource, resourceViewerConstraint(core, identity));
export interface DisplayedResourceViewer {
  region: WorkbenchPanelRegion;
  widget: WorkbenchWidgetPlacement;
  identity: PlacementIdentity;
  resource: ResourceRef;
}
export const displayedResourceViewers = (core: WorkbenchCore): DisplayedResourceViewer[] => {
  const content = core.pages.getContent();
  const candidates = [
    ...(content ? [{ region: "main" as const, widget: content }] : []),
    ...(["main", "secondary", "side"] as const).flatMap((region) =>
      core.layout.getLayout().regions[region].widgets.map((widget) => ({ region, widget })),
    ),
  ];
  return candidates.flatMap(({ region, widget }) => {
    const identity = widget.placementIdentity;
    if (!identity || !widget.resource || resourceViewerBinding(core, identity)?.kind !== "binding") return [];
    return [{ region, widget, identity, resource: widget.resource }];
  });
};
export const sameViewer = (left: PlacementIdentity, right: PlacementIdentity) =>
  placementIdentityKey(left) === placementIdentityKey(right);
export const findDisplayedResource = (
  core: WorkbenchCore,
  resource: ResourceRef,
  exclude?: PlacementIdentity,
  context?: ResourceConstraint,
) => {
  const key = core.pages.resourceReferenceKey(resource, context);
  return displayedResourceViewers(core).find(
    (viewer) =>
      (!exclude || !sameViewer(viewer.identity, exclude)) &&
      viewerResourceKey(core, viewer.resource, viewer.identity) === key,
  );
};
