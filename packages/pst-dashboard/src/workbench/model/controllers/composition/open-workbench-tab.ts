import type { PageLocation } from "@pstdio/sdk/extensions";
import type { WorkbenchPanelRegion, WorkbenchWidgetPlacement } from "../../registries/layout/layout-types";
import type { WorkbenchOwnedPlacementItem } from "../../registries/placements/owned-placement-lifecycle";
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
  const { closable, contributionId, placementIdentity, resource, title, viewTab, pageOwnerLocation } = placement;
  return {
    projectId,
    location: pageOwnerLocation ?? location,
    placement: { closable, contributionId, placementIdentity, resource, title, viewTab },
    region,
  };
};

const pinIntent = (item: WorkbenchOwnedPlacementItem) => (item.kind === "binding" ? { open: "pin" as const } : {});

const assertProject = (core: WorkbenchCore, target: WorkbenchTabTarget) => {
  if (core.pages.store.getState().projectId !== target.projectId)
    throw new Error("Open this tab in its original project.");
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
  if (identity?.kind === "mode") {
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
