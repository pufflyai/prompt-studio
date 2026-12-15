import { Box, HStack, IconButton, Tabs } from "@chakra-ui/react";
import {
  buildTabVisibilityMenuActions,
  Header,
  ListRow,
  ScopedMenu as Menu,
  PANEL_HEADER_CONTROL_SIZE,
  PANEL_HEADER_TAB_SIZE,
  Portal,
  ScrollArea,
  Tooltip,
} from "@pstdio/ui";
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
import { WorkbenchHeaderContribution } from "../header/header-contribution";
import { useKeyboardTabStrip } from "../keybindings/use-keyboard-tab-strip";
import type { WorkbenchMenuItem } from "../menus/menu-items";
import { useFloatingMenu } from "../panel-menu/floating-menu-context";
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
  const { tabActions } = useFloatingMenu();
  const activeWidgetId = resolveDisplayedActiveWidgetId(visiblePlacements, regionState.activeWidgetId);
  useEffect(() => {
    if (!activeWidgetId || !viewport) return;
    const reveal = () => {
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
    };
    reveal();
    if (!tabActions) return;
    // The shared tools can take space after the tab first becomes active.
    const observer = new ResizeObserver(reveal);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [activeWidgetId, viewport, tabActions]);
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
      <IconButton
        size={PANEL_HEADER_CONTROL_SIZE}
        variant="ghost"
        aria-label={item.label}
        disabled={item.disabled}
        flexShrink={0}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onSelectLeadingItem(item);
        }}
      >
        <WorkbenchIcon name={item.icon ?? "plus"} size={14} />
      </IconButton>
    </Tooltip>
  ));
  if (!showTabs) {
    return (
      <HStack flex="1" h="full" minW="0" gap="2xs">
        {panelRegion ? (
          <WorkbenchPanelAddMenu
            workbench={workbench}
            region={panelRegion}
            resource={resource}
            panels={eligibleSubPanels}
          />
        ) : null}
        {leadingActions}
      </HStack>
    );
  }
  return (
    <HStack flex="1" h="full" minW="0" gap="2xs">
      <Tabs.Root
        value={activeWidgetId}
        onValueChange={(details) => {
          const placement = visiblePlacements.find((candidate) => candidate.widgetId === details.value);
          if (placement?.role === "location") {
            workbench.layout.setRegionActiveWidget(region, placement.widgetId);
            return;
          }
          workbench.layout.activatePanel(details.value);
        }}
        variant="subtle"
        colorPalette="gray"
        justify="start"
        size={PANEL_HEADER_TAB_SIZE}
        alignSelf="stretch"
        flex="0 1 auto"
        maxW="full"
        minW="0"
        h="full"
        position="relative"
        zIndex="1"
        onContextMenu={hasVisibilityMenu ? openVisibilityMenu : undefined}
      >
        {/* Overflowing tabs scroll horizontally; the overlay scrollbar adds no
            height so the active tab still meets the header's bottom edge.
          The content minimum overrides Zag's inline style; see ADR 0049. */}
        <ScrollArea
          viewportRef={setViewport}
          size="xs"
          h="full"
          maxW="full"
          minW="0"
          showVerticalScrollbar={false}
          showHorizontalScrollbar
          contentProps={{ h: "full", w: "full", minW: "0!" }}
        >
          {/* Chakra's size="sm" list sets a 36px min-height that overflows the 2rem header and
            makes the horizontal-only viewport scroll vertically; minH="0" lets h="full" win. */}
          <RegionTabList
            disabled={false}
            workbench={workbench}
            placements={visiblePlacements}
            activeWidgetId={activeWidgetId}
            panelRegion={panelRegion}
          />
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
      </Tabs.Root>
      {panelRegion ? (
        <WorkbenchPanelAddMenu
          workbench={workbench}
          region={panelRegion}
          resource={resource}
          panels={eligibleSubPanels}
        />
      ) : null}
      {leadingActions}
    </HStack>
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
  const { tabActions } = useFloatingMenu();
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
      {tabActions && (
        <Box h="full" w="fit-content" minW="0" maxW="45%" flexShrink={0}>
          <WorkbenchHeaderContribution panel="main" position="top" />
        </Box>
      )}
    </Header>
  );
};
