import type { ResourceContextAction } from "@pstdio/ui";
import type { WorkbenchCore, WorkbenchTabMenuGroup, WorkbenchWidgetPlacement } from "../../model";
import { findPlacementByWidgetId } from "../../model/registries/layout/layout-operations";
import { useWorkbenchResourceActionResolver } from "../../shell/menus/resource-actions";
import { createWorkbenchResourceMenu } from "../../shell/menus/resource-menu";
import { getPanelLabel } from "../../shell/region/panel-widget-open";
import { TabContextMenuContent } from "../../shell/region/tab-context-menu-content";
import type { useTabContextMenu } from "../../shell/region/use-tab-context-menu";
import { WorkbenchIcon } from "../../shell/shared/icon";

// PS-1128: the tab menu can move a tab into its own window or into another open window.
export interface WindowTarget {
  id: string;
  label: string;
}

interface RegionTabMenuProps {
  menu: ReturnType<typeof useTabContextMenu>["menu"];
  label: string;
  groups: readonly WorkbenchTabMenuGroup[];
  placement: WorkbenchWidgetPlacement;
  workbench: WorkbenchCore;
  /** Other open windows of the same project, in the order they were opened. */
  windows?: readonly WindowTarget[];
  onMoveToNewWindow?: () => void;
  onMoveToWindow?: (windowId: string) => void;
}
export const RegionTabMenu = (props: RegionTabMenuProps) => {
  const { menu, label, groups, placement, workbench, windows = [], onMoveToNewWindow, onMoveToWindow } = props;
  useWorkbenchResourceActionResolver(workbench);
  const currentRegion = findPlacementByWidgetId(workbench.layout.getLayout(), placement.widgetId)?.regionId;
  const destinations = workbench.getPanelDestinations(placement.widgetId).filter((region) => region !== currentRegion);
  const pin = () => {
    const pinned = placement.tabRetention === "preview";
    if (placement.placementIdentity) workbench.pinPlacement(placement.placementIdentity, pinned);
    else workbench.layout.updatePanel(placement.widgetId, { strategy: { kind: pinned ? "persistent" : "preview" } });
  };
  const close = () => {
    if (placement.placementIdentity) workbench.closePlacement(placement.placementIdentity);
    else workbench.layout.closePanel(placement.widgetId);
  };
  const tabAction = (
    key: string,
    title: string,
    icon: string,
    action: Pick<ResourceContextAction, "onClick" | "onSelect">,
  ) => ({
    key,
    label: title,
    icon: <WorkbenchIcon name={icon} size={14} />,
    group: { id: "tab", label: "Tab" },
    ...action,
  });
  const windowAction = (key: string, title: string, icon: string, onClick: () => void) => ({
    ...tabAction(key, title, icon, { onClick }),
    group: { id: "window", label: "Window" },
  });
  const actions = [
    ...(onMoveToNewWindow
      ? [windowAction("move-new-window", "Move to new window", "AppWindow", onMoveToNewWindow)]
      : []),
    ...windows.map((target) =>
      windowAction(`move-window-${target.id}`, `Move to ${target.label}`, "AppWindowMac", () =>
        onMoveToWindow?.(target.id),
      ),
    ),
    ...createWorkbenchResourceMenu(workbench, placement.resource, { menu: groups }, placement),
    ...(placement.tabRetention
      ? [tabAction("pin", placement.tabRetention === "preview" ? "Pin tab" : "Unpin tab", "pin", { onSelect: pin })]
      : []),
    ...destinations.map((region) =>
      tabAction(`move-${region}`, `Move to ${getPanelLabel(region)}`, "ArrowRight", {
        onClick: () => workbench.movePanel(placement.widgetId, region),
      }),
    ),
    ...(placement.closable ? [tabAction("close", "Close tab", "x", { onClick: close })] : []),
    tabAction("reset-layout", "Reset layout", "RotateCcw", { onClick: () => workbench.resetLayout() }),
  ];
  return <TabContextMenuContent menu={menu} label={label} actions={actions} />;
};
