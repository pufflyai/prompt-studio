import { PANEL_HEADER_CONTROL_SIZE, ResourceContextMenu, Tooltip, useUiPortalContainer, useUiScope } from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { type CSSProperties, useMemo } from "react";
import type { WorkbenchCore, WorkbenchPanelRegion } from "../../model";
import { openOwnedViewMenu, selectViewMenuPlacement } from "../../model/controllers/panel-menus/open-view-menu";
import { useMenuHeaderSettings } from "../header/use-menu-header-settings";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchActivePanel } from "../shared/use-workbench-active-panel";
import { useFloatingMenu } from "./floating-menu-context";
import { type PanelMenuEntry, resolvePanelMenuEntries } from "./panel-menu-entries";
import { WorkbenchPanelMenuSlot } from "./panel-menu-hosts";
import type { WorkbenchPanelMenuView } from "./use-panel-menu";
import "./panel-menu-button.css";

export const WorkbenchPanelMenuButton = (props: {
  workbench: WorkbenchCore;
  panel: WorkbenchPanelRegion;
  entry: PanelMenuEntry;
  view: WorkbenchPanelMenuView;
}) => {
  const { workbench, panel, entry, view } = props;
  const owner = useWorkbenchActivePanel(workbench, panel);
  const { configure } = useMenuHeaderSettings(workbench, owner);
  const floatingMenu = useFloatingMenu();
  const container = useUiPortalContainer();
  const active = useUiScope()?.active ?? true;
  const anchor = useMemo(
    () => ({
      getBoundingClientRect: () => {
        const rect = floatingMenu.bounds.current?.getBoundingClientRect();
        return DOMRect.fromRect(rect ? { x: rect.x, y: rect.y, width: rect.width, height: 0 } : {});
      },
    }),
    [floatingMenu.bounds],
  );
  const activity = workbench.viewMenus.getViewMenu(entry.id)?.purpose === "activity";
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
  const visible = active && open;
  const sameSide = resolvePanelMenuEntries(workbench, panel).filter((candidate) => candidate.region === entry.region);
  const label = `${open ? "Close" : "Open"} ${view.label}${sameSide.length > 1 ? `: ${entry.title}` : ""}`;
  const icon = <WorkbenchIcon name={entry.icon} size={14} />;
  const triggerProps = {
    id: `menu-opener-${entry.placement.widgetId}`,
    "aria-label": label,
    "aria-expanded": open,
    "data-workbench-menu-id": entry.id,
  };
  const actions = (["left", "right", "bottom"] as const).map((side) => ({
    key: side,
    label: `Open ${entry.title} on the ${side}`,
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
  const button = (
    <Tooltip content={entry.title}>
      <Button
        data-dashboard-icon-button=""
        {...triggerProps}
        data-size={PANEL_HEADER_CONTROL_SIZE}
        data-variant="ghost"
        onClick={view.canAttach ? () => select(!open) : undefined}
      >
        {icon}
      </Button>
    </Tooltip>
  );
  return (
    <ResourceContextMenu actions={actions}>
      <div style={{ display: "flex" }}>
        {view.canAttach ? (
          button
        ) : (
          <Popover
            container={container}
            open={visible}
            onOpenChange={(next) => {
              if (active) select(next);
            }}
            dismissible={false}
            onDismissAttempt={(details) => {
              if (active && details.reason === "escape-key") select(false);
            }}
          >
            <Tooltip content={entry.title} disabled={visible}>
              <PopoverTrigger
                render={
                  <Button
                    data-dashboard-icon-button=""
                    {...triggerProps}
                    data-size={PANEL_HEADER_CONTROL_SIZE}
                    data-variant="ghost"
                  >
                    {icon}
                  </Button>
                }
              />
            </Tooltip>
            <PopoverContent
              className="workbench-floating-panel-menu"
              aria-label={entry.title}
              side="bottom"
              align={entry.side === "left" ? "start" : "end"}
              collisionPadding={0}
              anchor={anchor}
              initialFocus="content"
              keepMounted
              style={
                {
                  minWidth,
                  maxWidth: Math.min(maxWidth, width),
                  maxHeight: floatingMenu.size.height || "var(--available-height)",
                  "--workbench-menu-max-height": floatingMenu.size.height
                    ? `${Math.max(0, floatingMenu.size.height - 2)}px`
                    : undefined,
                } as CSSProperties
              }
            >
              {view.placementId === entry.placement.widgetId ? (
                <WorkbenchPanelMenuSlot
                  key={entry.region}
                  region={entry.region}
                  presentation="floating"
                  active={visible}
                />
              ) : null}
            </PopoverContent>
          </Popover>
        )}
      </div>
    </ResourceContextMenu>
  );
};
