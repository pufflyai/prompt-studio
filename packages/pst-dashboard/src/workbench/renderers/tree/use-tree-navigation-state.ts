import {
  getWorkbenchPanelForMenuRegion,
  type WorkbenchCore,
  type WorkbenchLayout,
  type WorkbenchPanelInstance,
  type WorkbenchPanelRegion,
  type WorkbenchRegion,
  workbenchPanelMenuRegions,
  workbenchPanelRegions,
} from "../../model";
import { getResourceMenuPage } from "../../model/controllers/panel-menus/resource-menu-page";
import { findPlacementByWidgetId, resolveInstanceWidgetId } from "../../model/registries/layout/layout-operations";
import { resolvePageActivePlacement } from "../../model/registries/pages/page-active-placement";
import { useWorkbenchStore } from "../../shell/shared/use-workbench-store";
import { resolveTreeActiveResource } from "./tree-active-resource";

// Every owned tree follows its live panel; project navigation remains routed.
const hostPanels = new Map<WorkbenchRegion, WorkbenchPanelRegion>(
  workbenchPanelRegions.flatMap((panel) => [
    [panel, panel] as const,
    ...Object.values(workbenchPanelMenuRegions[panel]).map(
      (menu) => [menu, getWorkbenchPanelForMenuRegion(menu)] as const,
    ),
  ]),
);
const hostRegions = [...hostPanels.keys()];

/** Locate owned Main, Side and Secondary trees without consulting focus. */
export const resolveTreeHostRegion = (layout: WorkbenchLayout, instanceId: string, nested = false) =>
  hostRegions.find((region) =>
    layout.regions[region].widgets.some(
      (placement) =>
        placement.widgetId === instanceId && (nested || placement.pageContext || placement.menuOwnerWidgetId),
    ),
  );

export const useTreeNavigationState = (workbench: WorkbenchCore, placement?: WorkbenchPanelInstance) => {
  "use no memo";
  const projectId = useWorkbenchStore(workbench.pages.store, (state) => state.projectId);
  const routed = useWorkbenchStore(workbench.pages.store, (state) => state.location);
  // A tree in a view's Panel is not a layout widget. The widget that shows the view hosts and owns it.
  const hostId = useWorkbenchStore(workbench.layout.store, (state) =>
    placement ? resolveInstanceWidgetId(state.layout, placement) : undefined,
  );
  const nested = hostId !== placement?.instanceId;
  const hostRegion = useWorkbenchStore(workbench.layout.store, (state) =>
    hostId ? resolveTreeHostRegion(state.layout, hostId, nested) : undefined,
  );
  const host = useWorkbenchStore(workbench.layout.store, (state) =>
    hostRegion ? state.layout.regions[hostRegion].widgets.find((entry) => entry.widgetId === hostId) : undefined,
  );
  const ownerId = host?.menuOwnerWidgetId ?? (nested ? hostId : undefined);
  const owner = ownerId ? findPlacementByWidgetId(workbench.layout.getLayout(), ownerId)?.placement : undefined;
  const resourcePage = getResourceMenuPage(workbench, placement?.viewId);
  const capturedLocation = resourcePage
    ? { ...host?.pageContext, page: resourcePage.ref, resource: host?.resource }
    : host?.pageContext;
  const hostPage = capturedLocation?.page;
  const activePage = useWorkbenchStore(workbench.pages.store, (state) => {
    if (!hostPage) return state.activePageId ? state.pages[state.activePageId] : undefined;
    return Object.values(state.pages).find(
      (page) => page.ref.extensionId === hostPage.extensionId && page.ref.id === hostPage.id,
    );
  });
  const region = hostRegion && (capturedLocation || ownerId) ? hostPanels.get(hostRegion) : undefined;
  const activeLocation = capturedLocation ? { ...capturedLocation, resource: host?.resource } : routed;
  const activeResource = useWorkbenchStore(workbench.layout.store, (state) =>
    resolveTreeActiveResource(state.layout, activePage, activeLocation?.resource, region),
  );
  const identity = useWorkbenchStore(
    workbench.layout.store,
    (state) => resolvePageActivePlacement(state.layout, activePage, undefined, region)?.placementIdentity,
  );
  const slot = identity?.kind === "page" && activePage?.slots.find((slot) => slot.id === identity.slotId);
  // Collection slots select the exact resource row rather than the slot as a whole.
  const activeSlot =
    activePage && slot && (slot.item.kind === "view" || slot.item.binding.cardinality === "one")
      ? { page: activePage.ref, id: slot.id }
      : undefined;
  return { projectId, activeLocation, activeResource, activeSlot, hostRegion: region, owner };
};
