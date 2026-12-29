import { Box } from "@chakra-ui/react";
import { ScopedPopover as Popover, PopoverHeader, Portal, UiScopeActivity } from "@pstdio/ui";
import { PopoverWidthContext } from "pst-extensions/bridge/host";
import { type KeyboardEvent, type ReactNode, useContext, useId, useRef, useState } from "react";
import type { WorkbenchCore, WorkbenchStatusBarSlot, WorkbenchWidgetPlacement } from "../../model";
import { toPanelInstance } from "../../model/registries/layout/panel-api";
import { placesCollectionBar } from "../../renderers/collection-bar-parts";
import { useTreeRead } from "../../renderers/tree/use-tree-read";
import { ControlSlot, ControlSlotProvider } from "../header/control-slot";
import { WorkbenchWidgetHost } from "../region/widget-host";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { ViewActivityContext } from "../shared/view-activity-context";

interface StatusItemPopoverProps {
  workbench: WorkbenchCore;
  placement: WorkbenchWidgetPlacement;
  viewId: string;
  slot: WorkbenchStatusBarSlot;
  shown: boolean;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}

// Share the finite root read with the popover. Only the open tree mounts rows and loads more pages.
const StatusTreeRead = ({
  workbench,
  placement,
  viewId,
}: Pick<StatusItemPopoverProps, "workbench" | "placement" | "viewId">) => {
  useTreeRead(
    workbench,
    viewId,
    placement.resource,
    viewId,
    undefined,
    `status-tree:${useId()}`,
    toPanelInstance(placement),
  );
  return null;
};

// Enter the tree from the popover or its header. The list owns navigation once a row has focus.
const enterTree = (event: KeyboardEvent<HTMLDivElement>) => {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const target = event.target;
  if (!(target instanceof HTMLElement) || !event.currentTarget.contains(target)) return;
  if (target.closest("[role=listbox],input,textarea,select,[contenteditable=true]")) return;

  // A scrolled virtual list can have its tab stop outside the mounted rows.
  const rows = event.currentTarget.querySelectorAll<HTMLElement>(
    '[data-tree-list-focus-id]:not([aria-disabled="true"])',
  );
  const viewport = rows[0]?.closest('[data-scope="scroll-area"][data-part="viewport"]')?.getBoundingClientRect();
  const visible = Array.from(rows).filter((row) => {
    if (!viewport) return true;
    const rect = row.getBoundingClientRect();
    return rect.top >= viewport.top && rect.bottom <= viewport.bottom;
  });
  const row = visible.find((row) => row.tabIndex === 0) ?? visible.at(event.key === "ArrowUp" ? -1 : 0);
  if (!row) return;
  event.preventDefault();
  row.focus();
};

export const StatusItemPopover = (props: StatusItemPopoverProps) => {
  const { workbench, placement, viewId, slot, open, onOpenChange, children } = props;
  const [width, setWidth] = useState(0);
  const detail = {
    ...placement,
    widgetId: JSON.stringify(["status-popover", placement.widgetId]),
    contributionId: viewId,
    viewId,
    title: workbench.views.getView(viewId)?.title,
  };
  const view = useWorkbenchStore(workbench.views.store, () => workbench.views.getView(viewId));
  const content = useRef<HTMLDivElement>(null);
  const body = view?.body;
  const isTree = body?.kind === "tree";
  const headerViewId = view?.header?.viewId;
  // A view with a toolbar keeps its buttons there, and floating ones lie over the content.
  const hasControls =
    !placesCollectionBar(view?.content) &&
    view?.content?.children.some(
      (child) =>
        child.kind === "live" ||
        (child.kind === "action" && child.subject === "view" && child.placement !== "floating"),
    );
  const active = useContext(ViewActivityContext);
  const nonSearchableTree = isTree && !body.searchable;
  // Mount with the warm snapshot on first open, then let Activity retain scroll and loaded pages.
  const [opened, setOpened] = useState(open);
  if (open && !opened) setOpened(true);
  return (
    <Popover.Root
      open={open}
      onOpenChange={(event) => onOpenChange(event.open)}
      initialFocusEl={isTree ? () => content.current : undefined}
      variant="widget"
      lazyMount={false}
      unmountOnExit={false}
      positioning={{
        placement: ({ leading: "top-start", center: "top", trailing: "top-end" } as const)[slot],
        offset: { mainAxis: 4 },
      }}
    >
      {children}
      {active && props.shown && nonSearchableTree ? (
        <StatusTreeRead workbench={workbench} placement={detail} viewId={viewId} />
      ) : null}
      <Portal>
        {/* A closed popover still lays out its iframe so it can report its height. */}
        <Popover.Positioner inert={!open} visibility={open ? undefined : "hidden"}>
          <Popover.Content
            ref={content}
            w={width ? `${width}px` : undefined}
            aria-label={detail.title}
            hidden={false}
            onKeyDown={isTree ? enterTree : undefined}
          >
            <ControlSlotProvider>
              {/* A view with controls of its own gets a titled header, like the panel tab it replaces. */}
              {headerViewId || hasControls ? (
                <PopoverHeader
                  icon={view?.icon ? <WorkbenchIcon name={view.icon} size={16} /> : null}
                  title={<Popover.Title>{view?.title}</Popover.Title>}
                  flexShrink="0"
                  actions={
                    <Box display="flex" minW="0">
                      <ControlSlot name="popover-controls" />
                      {headerViewId ? (
                        <UiScopeActivity active={open}>
                          <WorkbenchWidgetHost
                            workbench={workbench}
                            region="main"
                            statusBar
                            // Its own read owner: sharing the list's would cancel one of the two reads.
                            placement={{
                              ...detail,
                              widgetId: JSON.stringify(["status-popover-header", placement.widgetId]),
                              placementIdentity: undefined,
                            }}
                            viewId={headerViewId}
                            visible={open}
                          />
                        </UiScopeActivity>
                      ) : null}
                    </Box>
                  }
                />
              ) : null}
              <Popover.Body>
                <ViewActivityContext value={open}>
                  <UiScopeActivity active={open}>
                    <PopoverWidthContext value={setWidth}>
                      {opened || !nonSearchableTree ? (
                        <WorkbenchWidgetHost
                          workbench={workbench}
                          region="main"
                          statusBar
                          placement={detail}
                          sizing="bounded-height"
                        />
                      ) : null}
                    </PopoverWidthContext>
                  </UiScopeActivity>
                </ViewActivityContext>
              </Popover.Body>
            </ControlSlotProvider>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};
