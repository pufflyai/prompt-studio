import { contributionRefId, type NavigationTargetPage } from "@pstdio/sdk/extensions";
import { findPlacementByWidgetId } from "../../registries/layout/layout-operations";
import type { WorkbenchWidgetPlacement } from "../../registries/layout/layout-types";
import type { NavigationTargetCompound } from "../../registries/navigation/navigation-registry";
import type { WorkbenchPageContribution } from "../../registries/pages/page-registry";
import { resourceMatchesConstraint } from "../../shared/contributions/reference-id";
import type { WorkbenchCore } from "../../workbench-core-types";
import { prepareWorkbenchNavigation } from "../navigation/compound-navigation";
import { panelResourcePageTarget } from "../navigation/resource-page-tab";
import { pageLocationTarget } from "../page-location/page-location-target";

/** The open section, when the page shows the same view as the panel. */
const sectionOnPage = (page: WorkbenchPageContribution | undefined, placement: WorkbenchWidgetPlacement) =>
  page?.view && contributionRefId(page.view) === placement.viewId ? placement.viewTab : undefined;

export const panelPageDropTarget = (core: WorkbenchCore, instanceId: string) => {
  const found = findPlacementByWidgetId(core.layout.getLayout(), instanceId);
  const resource = found?.placement.resource;
  const identity = found?.placement.placementIdentity;
  if (!identity || found.regionId === "main") return;
  const context = found.placement.pageContext;
  const page = core.pages
    .listPages()
    .find(
      (page) =>
        (resource ? page.resource && resourceMatchesConstraint(page.resource, resource) : !page.resource) &&
        page.ref.id === context?.page.id &&
        page.ref.extensionId === context.page.extensionId,
    );
  if (page)
    return pageLocationTarget({
      ...context,
      page: page.ref,
      resource,
      section: found.placement.section,
      position: found.placement.position,
      tab: sectionOnPage(page, found.placement),
    });
  const panel =
    identity.kind === "mode"
      ? core.modePlacements.listPlacements(identity.modeId).find((placement) => placement.id === identity.placementId)
          ?.ref
      : undefined;
  const target = panel && panelResourcePageTarget(core, panel, resource);
  if (!target) return;
  const { page: ref } = target;
  const opened = core.pages
    .listPages()
    .find((page) => page.ref.id === ref.id && page.ref.extensionId === ref.extensionId);
  return { ...target, tab: sectionOnPage(opened, found.placement) };
};

// An explicit Main drop moves an already displayed resource instead of focusing its side viewer.
export const openDroppedPage = (core: WorkbenchCore, target: NavigationTargetPage | NavigationTargetCompound) => {
  if (target.kind === "compound")
    return prepareWorkbenchNavigation(core, target.targets, { reuseViewers: false }).commit();
  const result = core.pageLocations.navigate(target);
  if (!result.ok) throw new Error(result.diagnostic.message);
  return result;
};
