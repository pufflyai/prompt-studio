import { Box, Button, IconButton, type IconButtonProps } from "@chakra-ui/react";
import { PANEL_HEADER_CONTROL_SIZE, ScopedPopover as Popover, Portal, ResourceContextMenu, Tooltip } from "@pstdio/ui";
import { useRef, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore, WorkbenchPanelRegion } from "../../model";
import { openOwnedViewMenu, selectViewMenuPlacement } from "../../model/controllers/panel-menus/open-view-menu";
import { useMenuHeaderSettings } from "../header/use-menu-header-settings";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchActivePanel } from "../shared/use-workbench-active-panel";
import { useFloatingMenu } from "./floating-menu-context";
import { type PanelMenuEntry, resolvePanelMenuEntries } from "./panel-menu-entries";
import { WorkbenchPanelMenuSlot } from "./panel-menu-hosts";
import type { WorkbenchPanelMenuView } from "./use-panel-menu";

type MenuTriggerProps = IconButtonProps & { entry: PanelMenuEntry; labelled?: boolean };

const MenuTrigger = ({ entry, labelled, "aria-label": label, ...rest }: MenuTriggerProps) => {
  const icon = <WorkbenchIcon name={entry.icon} size={14} />;
  if (!labelled)
    return (
      <IconButton {...rest} aria-label={label} size={PANEL_HEADER_CONTROL_SIZE} variant="ghost">
        {icon}
      </IconButton>
    );
  return (
    <Button {...rest} size="xs" variant={rest["aria-expanded"] ? "subtle" : "ghost"}>
      {icon}
      {entry.title}
    </Button>
  );
};

export const WorkbenchPanelMenuButton = (props: {
  workbench: WorkbenchCore;
  panel: WorkbenchPanelRegion;
  entry: PanelMenuEntry;
  view: WorkbenchPanelMenuView;
  /** Shows the title beside the icon. */
  labelled?: boolean;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, panel, entry, view } = props;
  const owner = useWorkbenchActivePanel(workbench, panel);
  const { configure } = useMenuHeaderSettings(workbench, owner);
  const floatingMenu = useFloatingMenu();
  const activity = workbench.viewMenus.getViewMenu(entry.id)?.purpose === "activity";
  // A row of controls inside the page keeps its place above the open menu.
  const button = useRef<HTMLDivElement>(null);
  const [rowHeight, setRowHeight] = useState(0);
  const maxHeight = Math.max(0, floatingMenu.size.height - rowHeight);
  const maxWidth = activity ? 480 : 320;
  const width = floatingMenu.size.width || maxWidth;
  const minWidth = Math.min(activity ? 400 : 240, width);
  const open = view.canAttach
    ? view.placementId === entry.placement.widgetId && !view.collapsed
    : floatingMenu.ids.includes(entry.placement.widgetId);
  const select = (nextOpen: boolean) => {
    const peers = resolvePanelMenuEntries(workbench, panel);
    if (!peers.some((candidate) => candidate.placement.widgetId === entry.placement.widgetId)) return;
    const closing = peers.filter((candidate) => candidate.region === entry.region);
    if (!view.canAttach) {
      setRowHeight((props.labelled && button.current?.closest("header")?.offsetHeight) || 0);
      floatingMenu.setOpen(
        entry.placement.widgetId,
        nextOpen,
        closing.map((peer) => peer.placement.widgetId),
      );
      if (nextOpen) selectViewMenuPlacement(workbench, entry.placement.widgetId);
      return;
    }
    workbench.panelMenuState.setSelection(
      closing.map((candidate) => candidate.key),
      nextOpen ? entry.key : undefined,
    );
    for (const peer of closing) floatingMenu.setOpen(peer.placement.widgetId, false);
    if (nextOpen) selectViewMenuPlacement(workbench, entry.placement.widgetId);
  };
  const sameSide = resolvePanelMenuEntries(workbench, panel).filter((candidate) => candidate.region === entry.region);
  const label = translate(open ? "closeNamed" : "openNamed", {
    name: sameSide.length > 1 ? `${view.label}: ${entry.title}` : view.label,
  });
  const triggerProps = {
    id: `menu-opener-${entry.placement.widgetId}`,
    "aria-label": label,
    "aria-expanded": open,
    "data-workbench-menu-id": entry.id,
    entry,
    labelled: props.labelled,
  };
  const actions = (["left", "right", "bottom"] as const).map((side) => ({
    key: side,
    label: translate("openAtPosition", {
      name: entry.title,
      position: translate({ left: "atLeft", right: "atRight", bottom: "atBottom" }[side]),
    }),
    isSelected: entry.side === side,
    onClick: async () => {
      const projectId = workbench.pages.store.getState().projectId;
      await configure({ menuSides: { [entry.id]: side } });
      if (projectId !== workbench.pages.store.getState().projectId || !owner) return;
      const current = resolvePanelMenuEntries(workbench, panel).find(
        (candidate) => candidate.placement.widgetId === entry.placement.widgetId,
      );
      if (current?.side !== side) return;
      openOwnedViewMenu(workbench, owner.widgetId, entry.id);
      const peers = resolvePanelMenuEntries(workbench, panel)
        .filter((candidate) => candidate.region === current.region)
        .map((candidate) => candidate.placement.widgetId);
      floatingMenu.setOpen(entry.placement.widgetId, true, peers);
    },
  }));
  if (view.singlePane && view.placementId === entry.placement.widgetId) return null;
  const attached = (
    <Tooltip content={entry.title}>
      <MenuTrigger {...triggerProps} onClick={view.canAttach ? () => select(!open) : undefined} />
    </Tooltip>
  );
  return (
    <ResourceContextMenu actions={actions}>
      <Box ref={button} display="flex">
        {view.canAttach ? (
          attached
        ) : (
          <Popover.Root
            ids={{ trigger: triggerProps.id }}
            open={open}
            onOpenChange={({ open }) => select(open)}
            closeOnInteractOutside={false}
            lazyMount={false}
            unmountOnExit={false}
            positioning={{
              placement: entry.side === "left" ? "bottom-start" : "bottom-end",
              getAnchorRect: () => {
                const rect = floatingMenu.bounds.current?.getBoundingClientRect();
                return rect ? { x: rect.x, y: rect.y + rowHeight, width: rect.width, height: 0 } : null;
              },
              offset: { mainAxis: 0 },
              flip: false,
              slide: false,
              overflowPadding: 0,
            }}
          >
            <Tooltip content={entry.title} ids={{ trigger: triggerProps.id }}>
              <Popover.Trigger asChild>
                <MenuTrigger {...triggerProps} />
              </Popover.Trigger>
            </Tooltip>
            <Portal>
              <Popover.Positioner>
                <Popover.Content
                  aria-label={entry.title}
                  w="max-content"
                  minW={`min(${minWidth}px, var(--available-width))`}
                  maxW={`min(${Math.min(maxWidth, width)}px, var(--available-width))`}
                  maxH={floatingMenu.size.height ? `${maxHeight}px` : "var(--available-height)"}
                  overflow="hidden"
                  css={
                    floatingMenu.size.height
                      ? {
                          "--workbench-menu-max-height": `${Math.max(0, maxHeight - 2)}px`,
                          "& iframe, & [data-workbench-region-scroll] > [data-part=viewport]": {
                            maxHeight: `${Math.max(0, maxHeight - 2)}px`,
                          },
                        }
                      : undefined
                  }
                  p="0"
                >
                  {view.placementId === entry.placement.widgetId ? (
                    <WorkbenchPanelMenuSlot
                      key={entry.region}
                      region={entry.region}
                      presentation="floating"
                      active={open}
                    />
                  ) : null}
                </Popover.Content>
              </Popover.Positioner>
            </Portal>
          </Popover.Root>
        )}
      </Box>
    </ResourceContextMenu>
  );
};
