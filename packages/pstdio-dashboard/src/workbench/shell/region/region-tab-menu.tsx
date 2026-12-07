import { ScopedMenu as Menu, Portal, type ResourceContextAction, ResourceMenuItems, useUiScope } from "@pstdio/ui";
import { useContext, useId, useRef } from "react";
import type { WorkbenchCore, WorkbenchPanelRegion, WorkbenchTabMenuGroup, WorkbenchWidgetPlacement } from "../../model";
import { createWorkbenchTabTarget } from "../../model/controllers/composition/open-workbench-tab";
import { closeWorkbenchTab, reopenClosedTabCommandId } from "../../model/controllers/composition/reopen-tab";
import { findPlacementByWidgetId } from "../../model/registries/layout/layout-operations";
import { workbenchPanelRegions } from "../../model/registries/layout/layout-regions";
import { runUserAction } from "../../model/shared/run-user-action";
import { useWorkbenchResourceActionResolver } from "../menus/resource-actions";
import { createWorkbenchResourceMenu } from "../menus/resource-menu";
import { WorkbenchIcon } from "../shared/icon";
import { getPanelLabel } from "./panel-widget-open";
import { WorkbenchTabWindowContext } from "./tab-window-context";
import { usePanelPositionIcons } from "./use-panel-position-icons";
import type { useTabContextMenu } from "./use-tab-context-menu";

interface RegionTabMenuProps {
  menu: ReturnType<typeof useTabContextMenu>["menu"];
  label: string;
  groups: readonly WorkbenchTabMenuGroup[];
  placement: WorkbenchWidgetPlacement;
  region?: WorkbenchPanelRegion;
  workbench: WorkbenchCore;
}
export const RegionTabMenu = (props: RegionTabMenuProps) => {
  const { menu, label, groups, placement, region, workbench } = props;
  const icons = usePanelPositionIcons(workbench);
  const labelId = useId();
  useWorkbenchResourceActionResolver(workbench);
  const root = useUiScope()?.root;
  const pending = useRef<ResourceContextAction | null>(null);
  const openWindow = useContext(WorkbenchTabWindowContext);
  const currentRegion = findPlacementByWidgetId(workbench.layout.getLayout(), placement.widgetId)?.regionId;
  const panel = workbenchPanelRegions.find((region) => region === currentRegion);
  const destinations = workbench.getPanelDestinations(placement.widgetId).filter((region) => region !== currentRegion);
  const pin = () => {
    const pinned = placement.tabRetention === "preview";
    if (placement.placementIdentity) workbench.pinPlacement(placement.placementIdentity, pinned);
    else workbench.layout.updatePanel(placement.widgetId, { strategy: { kind: pinned ? "persistent" : "preview" } });
  };
  const close = () =>
    runUserAction(workbench, "Close tab", () =>
      closeWorkbenchTab(workbench, placement.widgetId, placement.placementIdentity),
    );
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
  const reopenContext = { region, projectId: workbench.pages.store.getState().projectId };
  const canReopen = region && workbench.commands.isCommandEnabled(reopenClosedTabCommandId, undefined, reopenContext);
  const actions = [
    ...(openWindow && panel
      ? [
          {
            ...tabAction("open-new-window", "Open in new window", "AppWindow", {
              onClick: () =>
                runUserAction(workbench, "Open tab in new window", () =>
                  openWindow(createWorkbenchTabTarget(workbench, placement, panel)),
                ),
            }),
            group: { id: "window", label: "Window" },
          },
        ]
      : []),
    ...createWorkbenchResourceMenu(workbench, placement.resource, { menu: groups }, placement),
    ...(placement.tabRetention
      ? [tabAction("pin", placement.tabRetention === "preview" ? "Pin tab" : "Unpin tab", "pin", { onSelect: pin })]
      : []),
    ...destinations.map((region) =>
      tabAction(`move-${region}`, `Move to ${getPanelLabel(region)}`, icons[region], {
        onClick: () => workbench.movePanel(placement.widgetId, region),
      }),
    ),
    ...(placement.closable ? [tabAction("close", "Close tab", "x", { onClick: close })] : []),
    ...(canReopen
      ? [
          tabAction("reopen", "Reopen closed tab", "RotateCcw", {
            onClick: () =>
              runUserAction(workbench, "Reopen closed tab", () =>
                workbench.commands.executeCommand(reopenClosedTabCommandId, undefined, reopenContext),
              ),
          }),
        ]
      : []),
    tabAction("reset-layout", "Reset layout", "RotateCcw", { onClick: () => workbench.resetLayout() }),
  ];
  return (
    <Menu.RootProvider
      value={menu}
      lazyMount
      unmountOnExit
      onExitComplete={() => {
        const action = pending.current;
        pending.current = null;
        if (action) {
          const contentId = menu.api.getContentProps().id;
          const content = contentId
            ? (root?.current ?? document).querySelector<HTMLElement>(`#${CSS.escape(contentId)}`)
            : null;
          const focused = document.activeElement;
          // A newer menu or input keeps the focus it received while this menu was closing.
          if (focused === document.body || content?.contains(focused)) {
            const triggerId = menu.api.getContextTriggerProps().id;
            if (triggerId)
              (root?.current ?? document)
                .querySelector<HTMLElement>(`#${CSS.escape(triggerId)}`)
                ?.focus({ preventScroll: true });
          }
        }
        void action?.onClick?.();
      }}
    >
      <Portal>
        <Menu.Positioner>
          <Menu.Content aria-labelledby={labelId}>
            <span id={labelId} className="dashboard-visually-hidden">
              {label} context menu
            </span>
            {menu.api.open ? (
              <ResourceMenuItems
                actions={actions}
                onSelect={(action) => {
                  void action.onSelect?.();
                  if (action.closeOnSelect === false) void action.onClick?.();
                  else pending.current = action;
                }}
              />
            ) : null}
          </Menu.Content>
        </Menu.Positioner>
      </Portal>
    </Menu.RootProvider>
  );
};
