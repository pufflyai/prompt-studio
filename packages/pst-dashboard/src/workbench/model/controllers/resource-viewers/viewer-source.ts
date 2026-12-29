import type { PlacementIdentity } from "../../registries/layout/placement-identity";
import { getWorkbenchPageRegistryInternals } from "../../registries/pages/page-registry-internals";
import type { WorkbenchCore } from "../../workbench-core-types";
import { sameViewer } from "./displayed-viewers";
import { retainedViewerSource } from "./retained-viewer-source";
import { hasViewerHost, transferredViewerIdentity, type ViewerHost } from "./viewer-host-continuity";

export const currentViewerSource = (core: WorkbenchCore, identity: PlacementIdentity, host?: ViewerHost) => {
  if (host && !hasViewerHost(core, host)) return undefined;
  const originalIdentity = identity;
  const matches = (widget: { widgetId: string; placementIdentity?: PlacementIdentity }) =>
    widget.placementIdentity &&
    (host ? host.widgetId === widget.widgetId : sameViewer(widget.placementIdentity, identity));
  const content = core.pages.getContent();
  if (!host && content && matches(content))
    return { region: "main" as const, widget: content, identity, resource: content.resource };
  if (!host) identity = transferredViewerIdentity(core, identity);
  if (content?.placementIdentity && matches(content))
    return {
      region: "main" as const,
      widget: content,
      identity: content.placementIdentity,
      resource: content.resource,
    };
  for (const region of ["main", "side", "secondary"] as const) {
    const widget = core.layout.getLayout().regions[region].widgets.find(matches);
    if (widget?.placementIdentity)
      return { region, widget, identity: widget.placementIdentity, resource: widget.resource };
  }
  if (host || identity !== originalIdentity) {
    const proposed = getWorkbenchPageRegistryInternals(core.pages)
      .getPublishingState()
      .placements.find((entry) =>
        host ? entry.value.widgetId === host.widgetId : sameViewer(entry.identity, identity),
      );
    if (proposed && ["main", "side", "secondary"].includes(proposed.region))
      return {
        region: proposed.region as "main" | "side" | "secondary",
        widget: proposed.value,
        identity: proposed.identity,
        resource: proposed.value.resource,
      };
  }
  return undefined;
};

export const openViewerSource = (core: WorkbenchCore, identity: PlacementIdentity, host?: ViewerHost) => {
  if (host && !hasViewerHost(core, host)) return undefined;
  return currentViewerSource(core, identity, host) ?? retainedViewerSource(core, host?.placementIdentity ?? identity);
};
