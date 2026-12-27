import type { PageLocation, PlacementIdentity } from "@pstdio/sdk/extensions";
import { workbenchText } from "@/workbench/model/shared/localization";
import { findPlacementByWidgetId } from "../../registries/layout/layout-operations";
import {
  type WorkbenchPanelRegion,
  type WorkbenchWidgetPlacement,
  workbenchPanelRegions,
} from "../../registries/layout/layout-types";
import type { WorkbenchCore } from "../../workbench-core-types";
import { openWorkbenchTab } from "./open-workbench-tab";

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
const closeTab = (core: WorkbenchCore, widgetId: string, identity?: PlacementIdentity) => {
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

/** Someone closes a tab. Closing the Side Panel's last tab closes the panel too. */
export const closeWorkbenchTab: typeof closeTab = (core, widgetId, identity) => {
  const open = core.sidePanel.getMode() !== "closed";
  const closed = closeTab(core, widgetId, identity);
  if (open && core.sidePanel.getMode() === "closed") core.sidePanel.setMode("closed");
  return closed;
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
    {
      id: reopenClosedTabCommandId,
      get label() {
        return workbenchText("reopenLatestTab");
      },
      category: "Panels and tabs",
      icon: "RotateCcw",
    },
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

const reopenTab = async (core: WorkbenchCore, tab: ClosedTab) => {
  if (core.pages.store.getState().projectId !== tab.projectId)
    throw new Error("Return to the original project to reopen this tab.");
  if (tab.placement.resource && core.resources.wasRemovedSince(tab.placement.resource, tab.removalVersion))
    throw new Error("This resource was removed and cannot be reopened.");
  await openWorkbenchTab(core, {
    ...tab,
    location: tab.placement.placementIdentity?.kind === "page" ? tab.location : undefined,
  });
};
