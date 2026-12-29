import type { NavigationTargetPage, ResourceRef } from "@pstdio/sdk/extensions";
import type { PanelLocation, WorkbenchWidgetPlacement } from "../../registries/layout/layout-types";
import type { NavigationTargetPanel } from "../../registries/navigation/navigation-registry";
import type { WorkbenchPageRegistryStoreState } from "../../registries/pages/page-registry";
import { resourceMatchesConstraint } from "../../shared/contributions/reference-id";
import type { WorkbenchCore } from "../../workbench-core-types";
import { getPageLocationPreparation } from "../page-location/page-location-preparation";
import { portablePagePanel } from "../page-runtime/portable-page-panel";
import { workbenchPanelPolicy } from "../shell/workbench-panel-policy";

/** The page that shows a panel's content in Main. */
export const panelResourcePageTarget = (
  core: WorkbenchCore,
  panel: NavigationTargetPanel["panel"],
  resource?: ResourceRef,
) => {
  if (panel.kind !== "placement") return;
  const page = core.pages.listPages().find((page) => {
    if (resource ? !page.resource || !resourceMatchesConstraint(page.resource, resource) : page.resource) return false;
    return page.panelView?.id === panel.id && page.panelView.extensionId === panel.extensionId;
  });
  return page ? { kind: "page" as const, page: page.ref, resource } : undefined;
};

/** A page target that names Side or Bottom opens the page's content there as a tab. */
export const resolveResourceTabTarget = (
  core: WorkbenchCore,
  target: NavigationTargetPage | NavigationTargetPanel,
  state: WorkbenchPageRegistryStoreState<WorkbenchWidgetPlacement>,
  requestedLocation?: PanelLocation,
): { target: NavigationTargetPage | NavigationTargetPanel; location?: PanelLocation } => {
  if (target.kind === "panel" && target.region === "main") {
    const page = panelResourcePageTarget(core, target.panel, target.resource);
    // Main shows pages only. Content without one opens where its placement belongs.
    const { region: _region, ...panel } = target;
    return { target: page ? { ...page, open: target.open } : panel, location: requestedLocation };
  }
  if (target.kind !== "page" || !target.region || target.region === "main")
    return { target, location: requestedLocation };
  const { location, pageId } = getPageLocationPreparation(core.pageLocations).resolve(target);
  const page = state.pages[pageId];
  if (page?.modeId !== state.activeModeId) {
    const { region: _region, ...page } = target;
    return { target: page, location: requestedLocation };
  }
  const panel = page && portablePagePanel(page, core.modePlacements);
  if (
    !panel ||
    !page.resource ||
    !location.resource ||
    target.intent === "restore" ||
    !workbenchPanelPolicy(core, target.region, state.activeModeId, state).acceptsTabs
  )
    throw new Error(`Resource page cannot open in ${target.region}`);
  return {
    target: { kind: "panel", panel, region: target.region, resource: location.resource, open: target.open },
    location: {
      section: location.section,
      position: location.position,
      pageContext: { page: location.page, parent: location.parent, params: location.params },
      viewTab: location.tab,
    },
  };
};
