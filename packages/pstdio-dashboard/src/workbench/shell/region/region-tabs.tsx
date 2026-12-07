import {
  buildTabVisibilityMenuActions,
  Header,
  ListRow,
  ScopedMenu as Menu,
  PANEL_HEADER_CONTROL_SIZE,
  Portal,
  Tooltip,
} from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { Tabs } from "@ui-sdk/react/tabs";
import type { MouseEvent as ReactMouseEvent } from "react";
import { useEffect, useState } from "react";
import {
  type WorkbenchCore,
  type WorkbenchPanelRegion,
  type WorkbenchRegion as WorkbenchRegionId,
  type WorkbenchWidgetPlacement,
  workbenchPanelRegions,
} from "../../model";
import { runUserAction } from "../../model/shared/run-user-action";
import { hasCommandParameters } from "../command-palette/command-palette-params";
import { useKeyboardTabStrip } from "../keybindings/use-keyboard-tab-strip";
import type { WorkbenchMenuItem } from "../menus/menu-items";
import { WorkbenchIcon } from "../shared/icon";
import { workbenchBackgrounds } from "../theme/workbench-theme-background";
import { WorkbenchPanelAddMenu } from "./panel-add-menu";
import { RegionTabList } from "./region-tab-list";
import { resolveDisplayedActiveWidgetId, resolveTabIconName, toTabKey } from "./region-tabs-visibility";
import { useWorkbenchPanelRegionTabsState, useWorkbenchRegionTabsState } from "./region-tabs-visibility-hooks";

export {
  shouldShowPanelHeader,
  shouldShowRegionTabs,
  useWorkbenchPanelHeaderVisible,
} from "./region-tabs-visibility-hooks";

interface WorkbenchRegionTabsProps {
  workbench: WorkbenchCore;
  region: WorkbenchRegionId;
  visibilityStorageKey?: string;
}
const resolvePlacementIcon = (workbench: WorkbenchCore, placement: WorkbenchWidgetPlacement) => {
  const iconName = resolveTabIconName(
    placement,
    workbench.layout.getWidget(placement.contributionId),
    placement.resource
      ? workbench.resources.getKind(placement.resource.type, placement.resource.extensionId)?.icon
      : undefined,
  );
  return iconName ? <WorkbenchIcon name={iconName} size={14} /> : undefined;
};
interface WorkbenchRegionTabsContentProps extends WorkbenchRegionTabsProps {
  state: ReturnType<typeof useWorkbenchRegionTabsState>;
}

const WorkbenchRegionTabsContent = (props: WorkbenchRegionTabsContentProps) => {
  const { workbench, region, state } = props;
  const {
    commands,
    regionState,
    resource,
    tabStore,
    subPanelPlacements,
    visiblePlacements,
    leadingItems,
    panelRegion,
    eligibleSubPanels,
    showTabs,
    hasActions,
  } = state;
  const tabOverrides = tabStore.tabOverrides;
  const getKey = (placement: WorkbenchWidgetPlacement) => toTabKey(region, placement);
  const [viewport, setViewport] = useState<HTMLDivElement | null>(null);
  useKeyboardTabStrip(workbench, panelRegion, showTabs, visiblePlacements, viewport);
  const [menuOpen, setMenuOpen] = useState(false);
  const [anchor, setAnchor] = useState({ x: 0, y: 0, width: 0, height: 0 });
  const menuActions = buildTabVisibilityMenuActions(
    subPanelPlacements,
    tabOverrides,
    {
      onToggleTab: (key, hiddenByDefault) => tabStore.toggleTab(key, hiddenByDefault),
      onResetAll: () => tabStore.reset(),
    },
    getKey,
    {
      visibleIcon: <WorkbenchIcon name="eye" size={14} />,
      hiddenIcon: <WorkbenchIcon name="eye-off" size={14} />,
      resetIcon: <WorkbenchIcon name="rotate-ccw" size={14} />,
    },
    (placement) => resolvePlacementIcon(workbench, placement),
  );
  const hasVisibilityMenu = menuActions.length > 0;
  const openVisibilityMenu = (event: ReactMouseEvent<HTMLElement>) => {
    if (!hasVisibilityMenu) return;
    event.preventDefault();
    const target = event.target instanceof Element ? event.target.closest('[role="tab"]') : undefined;
    const rect = (target ?? event.currentTarget).getBoundingClientRect();
    setAnchor({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    setMenuOpen(true);
  };
  // Translate vertical wheel into horizontal scrolling so the tab strip scrolls
  // with a plain mouse wheel — no modifier key required.
  useEffect(() => {
    if (!viewport) return;
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY === 0 || viewport.scrollWidth <= viewport.clientWidth) return;
      viewport.scrollLeft += event.deltaY;
      event.preventDefault();
    };
    viewport.addEventListener("wheel", onWheel, { passive: false });
    return () => viewport.removeEventListener("wheel", onWheel);
  }, [viewport]);
  const activeWidgetId = resolveDisplayedActiveWidgetId(visiblePlacements, regionState.activeWidgetId);
  useEffect(() => {
    if (!activeWidgetId || !viewport) return;
    const tab = viewport.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!tab) return;
    const left = viewport.getBoundingClientRect().left + viewport.clientLeft;
    const right = left + viewport.clientWidth;
    const bounds = tab.getBoundingClientRect();
    const leftDelta = bounds.left - left;
    const rightDelta = bounds.right - right;
    // Revealing a tab must not scroll the split containers around its strip.
    if (leftDelta < 0 && rightDelta < 0) viewport.scrollLeft += Math.max(leftDelta, rightDelta);
    else if (leftDelta > 0 && rightDelta > 0) viewport.scrollLeft += Math.min(leftDelta, rightDelta);
  }, [activeWidgetId, viewport]);
  if (!showTabs && !hasActions) return null;
  const onSelectLeadingItem = (item: WorkbenchMenuItem) => {
    const command = commands[item.commandId]?.command;
    if (command && hasCommandParameters(command.params)) {
      workbench.commandPalette.requestParams({ record: { command }, label: item.label, args: item.args });
      return;
    }
    void runUserAction(workbench, item.label, () => workbench.commands.executeCommand(item.commandId, item.args));
  };
  const leadingActions = leadingItems.map((item) => (
    <Tooltip key={item.id} content={item.label}>
      <SdkButton
        data-size={PANEL_HEADER_CONTROL_SIZE}
        data-variant="ghost"
        aria-label={item.label}
        disabled={item.disabled}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onSelectLeadingItem(item);
        }}
        data-dashboard-icon-button=""
        style={{ flexShrink: "0" }}
      >
        <WorkbenchIcon name={item.icon ?? "plus"} size={14} />
      </SdkButton>
    </Tooltip>
  ));
  if (!showTabs) {
    return (
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)", flex: "1", height: "100%", minWidth: 0 }}>
        {panelRegion ? (
          <WorkbenchPanelAddMenu
            workbench={workbench}
            region={panelRegion}
            resource={resource}
            panels={eligibleSubPanels}
          />
        ) : null}
        {leadingActions}
      </div>
    );
  }
  return (
    <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)", flex: "1", height: "100%", minWidth: 0 }}>
      <Tabs
        value={activeWidgetId ?? null}
        onValueChange={(value) => {
          if (!value) return;
          const placement = visiblePlacements.find((candidate) => candidate.widgetId === value);
          if (placement?.role === "location") {
            workbench.layout.setRegionActiveWidget(region, placement.widgetId);
            return;
          }
          workbench.layout.activatePanel(value);
        }}
        className="workbench-region-tabs"
        onContextMenu={hasVisibilityMenu ? openVisibilityMenu : undefined}
      >
        <ScrollArea className="workbench-region-tabs-scroll">
          <ScrollAreaViewport ref={setViewport} data-workbench-tab-viewport>
            {/* Keep tabs shrinkable before the viewport begins to scroll. */}
            <ScrollAreaContent style={{ minWidth: 0, width: "100%", height: "100%", padding: 0 }}>
              <RegionTabList
                disabled={false}
                workbench={workbench}
                placements={visiblePlacements}
                activeWidgetId={activeWidgetId}
                panelRegion={panelRegion}
              />
            </ScrollAreaContent>
          </ScrollAreaViewport>
          <ScrollAreaScrollbar orientation="horizontal">
            <ScrollAreaThumb />
          </ScrollAreaScrollbar>
        </ScrollArea>
        {hasVisibilityMenu ? (
          <Menu.Root
            open={menuOpen}
            onOpenChange={(details) => setMenuOpen(details.open)}
            positioning={{
              placement: "bottom-start",
              getAnchorRect: () => anchor,
              offset: { mainAxis: 0 },
            }}
          >
            <Portal>
              <Menu.Positioner>
                <Menu.Content minW="220px" bg="bg">
                  {menuActions.map((action) => (
                    <Menu.Item key={action.key} value={action.key} asChild>
                      <ListRow
                        asChild
                        variant="full-width"
                        label={action.label}
                        icon={action.icon}
                        endContent={action.endContent}
                        disabled={action.isDisabled}
                        onActivate={action.onClick}
                      />
                    </Menu.Item>
                  ))}
                </Menu.Content>
              </Menu.Positioner>
            </Portal>
          </Menu.Root>
        ) : null}
      </Tabs>
      {panelRegion ? (
        <WorkbenchPanelAddMenu
          workbench={workbench}
          region={panelRegion}
          resource={resource}
          panels={eligibleSubPanels}
        />
      ) : null}
      {leadingActions}
    </div>
  );
};

interface WorkbenchPanelRegionTabsProps extends WorkbenchRegionTabsProps {
  region: WorkbenchPanelRegion;
}

const WorkbenchPanelRegionTabs = (props: WorkbenchPanelRegionTabsProps) => {
  const { workbench, region, visibilityStorageKey } = props;
  const state = useWorkbenchPanelRegionTabsState(workbench, region, visibilityStorageKey);
  return <WorkbenchRegionTabsContent {...props} state={state} />;
};

const WorkbenchOtherRegionTabs = (props: WorkbenchRegionTabsProps) => {
  const { workbench, region, visibilityStorageKey } = props;
  const state = useWorkbenchRegionTabsState(workbench, region, visibilityStorageKey);
  return <WorkbenchRegionTabsContent {...props} state={state} />;
};

export const WorkbenchRegionTabs = (props: WorkbenchRegionTabsProps) => {
  const { region } = props;
  const panel = workbenchPanelRegions.find((panelRegion) => panelRegion === region);
  return panel ? <WorkbenchPanelRegionTabs {...props} region={panel} /> : <WorkbenchOtherRegionTabs {...props} />;
};

export const WorkbenchMainTabTray = ({ workbench }: { workbench: WorkbenchCore }) => {
  const state = useWorkbenchRegionTabsState(workbench, "main");
  if (!state.showTabs && !state.hasActions) return null;
  return (
    <Header
      as="div"
      data-workbench-tab-tray="main"
      variant="main"
      bg={workbenchBackgrounds.main}
      flexShrink={0}
      minW="0"
      overflow="hidden"
      borderBottomWidth="1px"
      borderColor="border.subtle"
    >
      <WorkbenchRegionTabsContent workbench={workbench} region="main" state={state} />
    </Header>
  );
};
