import type { ResourceRef, StatusBarContext } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "../../core";

const regions = ["main", "side", "secondary"] as const;

export const readStatusBarContext = (core: WorkbenchCore): StatusBarContext | undefined => {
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
  const focusedRegion = core.focus.getActiveRegion();
  return {
    modeId: activeModeId,
    page: location ? { page: location.page, resource: identity(location.resource) } : undefined,
    activeView:
      views.find((view) => view.region === focusedRegion) ??
      views.find((view) => view.instanceId === layout.activeWidgetId) ??
      views.find((view) => view.region === "main"),
  };
};
