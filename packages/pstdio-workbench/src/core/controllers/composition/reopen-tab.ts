import type { PageLocation, PlacementIdentity } from "@pstdio/sdk/extensions";
import { findPlacementByWidgetId } from "../../registries/layout/layout-operations";
import {
  type WorkbenchPanelRegion,
  type WorkbenchWidgetPlacement,
  workbenchPanelRegions,
} from "../../registries/layout/layout-types";
import { pageSlots } from "../../registries/pages/page-main";
import type { WorkbenchCore } from "../../workbench-core-types";
import { pageLocationTarget } from "../page-location/page-location-target";

interface ClosedTab {
  projectId?: string;
  location?: PageLocation;
  placement: WorkbenchWidgetPlacement;
  region: WorkbenchPanelRegion;
  removalVersion: number;
}
const histories = new WeakMap<WorkbenchCore, ClosedTab[]>();
const reopening = new WeakMap<WorkbenchCore, Promise<void>>();
export const rememberClosedTab = (core: WorkbenchCore, tab: ClosedTab) => {
  const history = histories.get(core) ?? [];
  history.push(tab);
  const panelHistory = history.filter((closed) => closed.region === tab.region);
  if (panelHistory.length > 20) history.splice(history.indexOf(panelHistory[0]), 1);
  histories.set(core, history);
};
export const closeWorkbenchTab = (core: WorkbenchCore, widgetId: string, identity?: PlacementIdentity) => {
  if (identity) return core.closePlacement(identity);
  const found = findPlacementByWidgetId(core.layout.getLayout(), widgetId);
  if (!found || found.placement.placementIdentity) throw new Error(`Tab is no longer open: ${widgetId}`);
  const { placement, regionId } = found;
  const { projectId } = core.pages.store.getState();
  const region = workbenchPanelRegions.find((panel) => panel === regionId);
  core.layout.closePanel(widgetId);
  if (region)
    rememberClosedTab(core, { projectId, placement, region, removalVersion: core.resources.getRemovalVersion() });
};

export const reopenClosedTabCommandId = "workbench.reopenClosedTab";

const latest = (core: WorkbenchCore, region?: WorkbenchPanelRegion) => {
  const { projectId } = core.pages.store.getState();
  return histories
    .get(core)
    ?.slice()
    .reverse()
    .find((tab) => tab.projectId === projectId && (!region || tab.region === region));
};
export const registerReopenTab = (core: WorkbenchCore) => {
  core.commands.registerCommand(
    { id: reopenClosedTabCommandId, label: "Reopen latest tab", category: "Panels and tabs", icon: "RotateCcw" },
    {
      isEnabled: (_args, context) => Boolean(latest(core, context?.region)),
      async execute(_args, context) {
        const tab = latest(core, context?.region);
        if (!tab) return;
        const history = histories.get(core)!;
        history.splice(history.indexOf(tab), 1);
        const pending = (reopening.get(core) ?? Promise.resolve()).then(() => reopenTab(core, tab));
        reopening.set(
          core,
          pending.catch(() => undefined),
        );
        try {
          await pending;
        } catch (error) {
          rememberClosedTab(core, tab);
          throw error;
        }
      },
    },
  );
  core.keybindings.registerKeybinding({
    id: reopenClosedTabCommandId,
    action: { kind: "command", commandId: reopenClosedTabCommandId },
    keybinding: "Alt+Shift+R",
    allowInInputs: true,
  });
};

const reopenPageTab = async (
  core: WorkbenchCore,
  tab: ClosedTab,
  identity: Extract<PlacementIdentity, { kind: "page" }>,
) => {
  const { placement, region } = tab;
  if (tab.location) await core.navigation.openPage(pageLocationTarget(tab.location));
  assertProject(core, tab);
  const page = core.pages.getPage(identity.pageId);
  const slot = page && pageSlots(page).find((slot) => slot.id === identity.slotId);
  core.pages.openSlot({
    pageId: identity.pageId,
    slotId: identity.slotId,
    region,
    resource: placement.resource,
    ...pinIntent(slot?.item),
  });
  const reopened = core.layout.getActivePanel(region);
  if (reopened?.placementIdentity) core.pinPlacement(reopened.placementIdentity);
};

const pinIntent = (item: { kind: string; binding?: { cardinality: string } } | undefined) =>
  item?.kind === "binding" && item.binding?.cardinality === "many" ? { open: "pin" as const } : {};

const assertProject = (core: WorkbenchCore, tab: ClosedTab) => {
  if (core.pages.store.getState().projectId !== tab.projectId)
    throw new Error("Return to the original project to reopen this tab.");
};

const reopenTab = async (core: WorkbenchCore, tab: ClosedTab) => {
  assertProject(core, tab);
  const { placement, region } = tab;
  if (placement.resource && core.resources.wasRemovedSince(placement.resource, tab.removalVersion))
    throw new Error("This resource was removed and cannot be reopened.");
  const identity = placement.placementIdentity;
  const input = { resource: placement.resource, region };
  if (identity?.kind === "page") await reopenPageTab(core, tab, identity);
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
  assertProject(core, tab);
  if (region !== "main") core.shell.setRegionOpen(region, true);
};
