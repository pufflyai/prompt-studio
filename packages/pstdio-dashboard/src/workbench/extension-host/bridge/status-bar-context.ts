import type { ResourceRef, StatusBarContext } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "../../model";

const regions = ["main", "side", "secondary"] as const;
type ContentRegion = (typeof regions)[number];

const isContentRegion = (region: string | undefined): region is ContentRegion =>
  regions.some((candidate) => candidate === region);

/**
 * Reads the status-bar context while remembering the last focused content region.
 * Focusing the status bar itself (for example to open a widget popover) keeps the view the person was working in.
 */
export const createStatusBarContextReader = (core: WorkbenchCore) => {
  let contentRegion: ContentRegion | undefined;
  return () => {
    const focused = core.focus.getActiveRegion();
    if (isContentRegion(focused)) contentRegion = focused;
    return readStatusBarContext(core, contentRegion);
  };
};

const readStatusBarContext = (
  core: WorkbenchCore,
  focusedRegion: ContentRegion | undefined,
): StatusBarContext | undefined => {
  const { projectId, activeModeId, location } = core.pages.store.getState();
  if (!projectId) return undefined;

  const identity = (resource?: ResourceRef) =>
    resource && (!resource.projectId || resource.projectId === projectId)
      ? { id: resource.id, type: resource.type, extensionId: resource.extensionId ?? "pstdio", projectId }
      : undefined;
  const layout = core.layout.getLayout();
  const views = regions.flatMap((region) => {
    const tray = layout.regions[region];
    if (region !== "main" && !tray.visible) return [];
    const placement =
      (region === "main" ? core.pages.getContent() : undefined) ??
      tray.widgets.find((item) => item.widgetId === tray.activeWidgetId);
    if (!placement) return [];
    return [
      {
        region,
        viewId: placement.viewId ?? placement.contributionId,
        instanceId: placement.widgetId,
        page: placement.pageContext?.page ?? (region === "main" ? location?.page : undefined),
        resource: identity(placement.resource),
      },
    ];
  });
  return {
    modeId: activeModeId,
    page: location ? { page: location.page, resource: identity(location.resource) } : undefined,
    activeView:
      views.find((view) => view.region === focusedRegion) ??
      views.find((view) => view.instanceId === layout.activeWidgetId) ??
      views.find((view) => view.region === "main"),
  };
};
