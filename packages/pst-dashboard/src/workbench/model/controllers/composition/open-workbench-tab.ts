import type { PageLocation, PlacementIdentity } from "@pstdio/sdk/extensions";
import type { WorkbenchPanelRegion, WorkbenchWidgetPlacement } from "../../registries/layout/layout-types";
import { PAGE_MAIN_SLOT_ID, pageSlots } from "../../registries/pages/page-main";
import { opensTabPerResource } from "../../registries/placements/owned-placement-lifecycle";
import type { WorkbenchCore } from "../../workbench-core-types";
import { pageLocationTarget } from "../page-location/page-location-target";

export interface WorkbenchTabTarget {
  projectId?: string;
  location?: PageLocation;
  placement: Pick<
    WorkbenchWidgetPlacement,
    "closable" | "contributionId" | "placementIdentity" | "resource" | "title" | "viewTab"
  >;
  region: WorkbenchPanelRegion;
}

export const createWorkbenchTabTarget = (
  core: WorkbenchCore,
  placement: WorkbenchWidgetPlacement,
  region: WorkbenchPanelRegion,
): WorkbenchTabTarget => {
  const { projectId, location } = core.pages.store.getState();
  const { closable, contributionId, placementIdentity, resource, title, viewTab } = placement;
  const { pageOwnerLocation, position, section } = placement;
  const ownerLocation = pageOwnerLocation ?? location;
  const primary = placementIdentity?.kind === "page" && placementIdentity.slotId === PAGE_MAIN_SLOT_ID;
  return {
    projectId,
    location: primary && ownerLocation ? { ...ownerLocation, resource, position, section } : ownerLocation,
    placement: { closable, contributionId, placementIdentity, resource, title, viewTab },
    region,
  };
};

const pinIntent = (item: Parameters<typeof opensTabPerResource>[0]) =>
  opensTabPerResource(item) ? { open: "pin" as const } : {};

const assertProject = (core: WorkbenchCore, target: WorkbenchTabTarget) => {
  if (core.pages.store.getState().projectId !== target.projectId)
    throw new Error("Open this tab in its original project.");
};

const openPageTab = (
  core: WorkbenchCore,
  target: WorkbenchTabTarget,
  identity: Extract<PlacementIdentity, { kind: "page" }>,
) => {
  const { placement, region } = target;
  const page = core.pages.getPage(identity.pageId);
  const slot = page && pageSlots(page).find((slot) => slot.id === identity.slotId);
  if (!slot) throw new Error("This tab's tool is no longer installed.");
  core.pages.openSlot({
    pageId: identity.pageId,
    slotId: identity.slotId,
    region,
    resource: placement.resource,
    ...pinIntent(slot.item),
  });
  const opened = core.layout.getActivePanel(region);
  if (opened?.placementIdentity) core.pinPlacement(opened.placementIdentity);
};

export const openWorkbenchTab = async (core: WorkbenchCore, target: WorkbenchTabTarget) => {
  assertProject(core, target);
  const { location, placement, region } = target;
  const identity = placement.placementIdentity;
  if (location) {
    await core.navigation.openPage({ ...pageLocationTarget(location), intent: "restore" });
    assertProject(core, target);
  }
  const input = { resource: placement.resource, region };
  if (identity?.kind === "page") openPageTab(core, target, identity);
  else if (identity?.kind === "mode") {
    const declaration = core.modePlacements
      .listPlacements(identity.modeId)
      .find((item) => item.id === identity.placementId);
    if (!declaration) throw new Error("This tab's tool is no longer installed.");
    await core.navigation.openPanel({ ...input, ...pinIntent(declaration.item), panel: declaration.ref });
  } else if (identity?.kind === "shell") {
    const declaration = core.shellPlacements.getPlacement(identity.placementId);
    if (!declaration) throw new Error("This tab's tool is no longer installed.");
    await core.navigation.openPanel({
      ...input,
      ...pinIntent(declaration.item),
      panel: { kind: "shell-placement", id: identity.placementId },
    });
  } else core.layout.openWidget(placement.contributionId, { ...placement, region });
  assertProject(core, target);
  if (region !== "main") core.shell.setRegionOpen(region, true);
  const opened = core.layout.getActivePanel(region);
  const { viewTab } = placement;
  if (opened?.placementIdentity?.kind === "mode")
    core.modePlacements.updatePlacement(opened.placementIdentity, { viewTab });
  if (opened?.placementIdentity?.kind === "shell")
    core.shellPlacements.updatePlacement(opened.placementIdentity, { viewTab });
  return opened?.instanceId;
};
