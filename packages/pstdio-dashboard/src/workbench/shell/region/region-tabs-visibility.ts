import { contributionRefId } from "@pstdio/sdk/extensions";
import type {
  WorkbenchPageContribution,
  WorkbenchRegion,
  WorkbenchViewRegistry,
  WorkbenchWidgetPlacement,
} from "../../model";
import { hasFixedMainTabs, isFixedMainSlot } from "../../model/registries/pages/page-main";

// A shared horizontal toolbar belongs to the whole strip. Per-view controls keep their own movable dock.
export function sharedTabActions(page: WorkbenchPageContribution | undefined, views: WorkbenchViewRegistry) {
  if (!page || !hasFixedMainTabs(page)) return false;
  const headers = page.slots
    .filter((slot) => isFixedMainSlot(page, slot))
    .map(({ item }) =>
      item.kind === "view" ? views.getView(contributionRefId(item.view))?.header?.viewId : undefined,
    );
  const id = headers[0];
  if (!id || headers.length < 2 || !headers.every((header) => header === id)) return false;
  const body = views.getView(id)?.body;
  return body?.kind === "react" && body.actionBarOrientation === "horizontal";
}

export const toTabKey = (regionId: string, placement: WorkbenchWidgetPlacement) =>
  `${regionId}:${placement.contributionId}`;

// Sidenav placements compose as vertical navigation sections. They never become tabs.
export const suppressesSidenavTabStrip = (region: WorkbenchRegion, _placements: WorkbenchWidgetPlacement[]) =>
  region === "sidenav";

// A Sub Panel tab presents its widget; the resource on its placement only binds
// it to a Location. Location and content tabs present the resource they show.
export const resolveTabIconName = (
  placement: WorkbenchWidgetPlacement,
  widget: { icon?: string } | undefined,
  resourceKindIcon: string | undefined,
) => {
  const resourceIcon = placement.resource?.icon ?? resourceKindIcon;
  if (placement.role === "sub-panel") return widget?.icon ?? resourceIcon;
  return resourceIcon ?? widget?.icon;
};

export const resolveDisplayedActiveWidgetId = (
  visiblePlacements: WorkbenchWidgetPlacement[],
  activeWidgetId: string | undefined,
): string | undefined => {
  if (!activeWidgetId) return visiblePlacements[0]?.widgetId;
  const hasActive = visiblePlacements.some((placement) => placement.widgetId === activeWidgetId);
  if (hasActive) return activeWidgetId;
  return visiblePlacements[0]?.widgetId;
};
