import { type UseMenuReturn, VisuallyHidden } from "@chakra-ui/react";
import { ScopedMenu as Menu, Portal, type ResourceContextAction, ResourceMenuItems, useUiScope } from "@pstdio/ui";
import { useContext, useId, useRef } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore, WorkbenchPanelRegion, WorkbenchTabMenuGroup, WorkbenchWidgetPlacement } from "../../model";
import { createWorkbenchTabTarget } from "../../model/controllers/composition/open-workbench-tab";
import { openPanelAsPage, panelPageDropTarget } from "../../model/controllers/composition/panel-page-drop";
import { closeWorkbenchTab, reopenClosedTabCommandId } from "../../model/controllers/composition/reopen-tab";
import { pageLocationTarget } from "../../model/controllers/page-location/page-location-target";
import { findPlacementByWidgetId } from "../../model/registries/layout/layout-operations";
import { workbenchPanelRegions } from "../../model/registries/layout/layout-regions";
import { PAGE_MAIN_SLOT_ID } from "../../model/registries/pages/page-main";
import { runUserAction } from "../../model/shared/run-user-action";
import { createTreeCopyLinkAction } from "../../renderers/tree/tree-copy-link";
import { useWorkbenchResourceActionResolver } from "../menus/resource-actions";
import { createWorkbenchResourceMenu, createWorkbenchViewMenu } from "../menus/resource-menu";
import { WorkbenchIcon } from "../shared/icon";
import { WorkbenchTabWindowContext } from "./tab-window-context";

interface RegionTabMenuProps {
  menu: UseMenuReturn;
  label: string;
  groups: readonly WorkbenchTabMenuGroup[];
  placement: WorkbenchWidgetPlacement;
  region?: WorkbenchPanelRegion;
  workbench: WorkbenchCore;
}
export const RegionTabMenu = (props: RegionTabMenuProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { menu, label, groups, placement, region, workbench } = props;
  const labelId = useId();
  useWorkbenchResourceActionResolver(workbench);
  const root = useUiScope()?.root;
  const pending = useRef<ResourceContextAction | null>(null);
  const openWindow = useContext(WorkbenchTabWindowContext);
  const currentRegion = findPlacementByWidgetId(workbench.layout.getLayout(), placement.widgetId)?.regionId;
  const panel = workbenchPanelRegions.find((region) => region === currentRegion);
  const destinations = workbench.getPanelDestinations(placement.widgetId).filter((region) => region !== currentRegion);
  // Main shows one full page and takes no tabs. A tab moves there as its page, like a tab that is dropped on Main.
  const opensAsPage = !destinations.includes("main") && panelPageDropTarget(workbench, placement.widgetId);
  const pin = () => {
    const pinned = placement.tabRetention === "preview";
    if (placement.placementIdentity) workbench.pinPlacement(placement.placementIdentity, pinned);
    else workbench.layout.updatePanel(placement.widgetId, { strategy: { kind: pinned ? "persistent" : "preview" } });
  };
  const close = () =>
    runUserAction(workbench, translate("closeTab"), () =>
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
    group: { id: "panel", label: translate("panel") },
    ...action,
  });
  const reopenContext = { region, projectId: workbench.pages.store.getState().projectId };
  const canReopen = region && workbench.commands.isCommandEnabled(reopenClosedTabCommandId, undefined, reopenContext);
  // Only a page's own tab has an address. A tab beside the page shares the page's.
  const identity = placement.placementIdentity;
  const { location } = createWorkbenchTabTarget(workbench, placement, region ?? "main");
  const link =
    identity?.kind === "page" && identity.slotId === PAGE_MAIN_SLOT_ID && location
      ? createTreeCopyLinkAction(workbench, pageLocationTarget(location))
      : undefined;
  const actions = [
    ...createWorkbenchResourceMenu(workbench, placement.resource, { menu: groups }, placement),
    ...createWorkbenchViewMenu(workbench, placement),
    ...destinations.map((region) =>
      tabAction(
        `move-${region}`,
        translate({ side: "moveToSide", secondary: "moveToSecondary", main: "moveToMain" }[region]),
        "ArrowRight",
        {
          onClick: () => workbench.movePanel(placement.widgetId, region),
        },
      ),
    ),
    ...(opensAsPage
      ? [
          tabAction("move-main", translate("moveToMain"), "ArrowRight", {
            onClick: () =>
              runUserAction(workbench, translate("openPage"), () => openPanelAsPage(workbench, placement.widgetId)),
          }),
        ]
      : []),
    ...(openWindow && panel
      ? [
          tabAction("open-new-window", translate("openNewWindow"), "AppWindow", {
            onClick: () =>
              runUserAction(workbench, translate("openTabNewWindow"), () =>
                openWindow(createWorkbenchTabTarget(workbench, placement, panel)),
              ),
          }),
        ]
      : []),
    ...(placement.tabRetention
      ? [
          tabAction("pin", placement.tabRetention === "preview" ? translate("pinTab") : translate("unpinTab"), "pin", {
            onSelect: pin,
          }),
        ]
      : []),
    ...(placement.closable ? [tabAction("close", translate("closeTab"), "x", { onClick: close })] : []),
    ...(canReopen
      ? [
          tabAction("reopen", translate("reopenTab"), "RotateCcw", {
            onClick: () =>
              runUserAction(workbench, translate("reopenTab"), () =>
                workbench.commands.executeCommand(reopenClosedTabCommandId, undefined, reopenContext),
              ),
          }),
        ]
      : []),
    tabAction("reset-layout", translate("resetLayout"), "RotateCcw", { onClick: () => workbench.resetLayout() }),
    ...(link
      ? [
          {
            ...tabAction("copy-link", link.label, link.icon, {
              onSelect: () => runUserAction(workbench, link.label, () => navigator.clipboard.writeText(link.copyText)),
            }),
            group: { id: "location", label: translate("location") },
          },
        ]
      : []),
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
            <VisuallyHidden id={labelId}>{translate("namedContextMenu", { name: label })}</VisuallyHidden>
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
