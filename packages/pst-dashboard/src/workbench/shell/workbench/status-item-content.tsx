import { ScopedPopover as Popover, Portal, UiScopeActivity } from "@pstdio/ui";
import { PopoverWidthContext } from "pst-extensions/bridge/host";
import { type ReactNode, useState } from "react";
import type { WorkbenchCore, WorkbenchStatusBarSlot, WorkbenchWidgetPlacement } from "../../model";
import { WorkbenchWidgetHost } from "../region/widget-host";
import { ViewActivityContext } from "../shared/view-activity-context";

interface StatusItemPopoverProps {
  workbench: WorkbenchCore;
  placement: WorkbenchWidgetPlacement;
  viewId: string;
  slot: WorkbenchStatusBarSlot;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}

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
  return (
    <Popover.Root
      open={open}
      onOpenChange={(event) => onOpenChange(event.open)}
      variant="widget"
      lazyMount={false}
      unmountOnExit={false}
      positioning={{
        placement: ({ leading: "top-start", center: "top", trailing: "top-end" } as const)[slot],
        offset: { mainAxis: 4 },
      }}
    >
      {children}
      <Portal>
        {/* A closed popover still lays out its iframe so it can report its height. */}
        <Popover.Positioner inert={!open} visibility={open ? undefined : "hidden"}>
          <Popover.Content w={width ? `${width}px` : undefined} aria-label={detail.title} hidden={false}>
            <Popover.Body>
              <ViewActivityContext value={open}>
                <UiScopeActivity active={open}>
                  <PopoverWidthContext value={setWidth}>
                    <WorkbenchWidgetHost
                      workbench={workbench}
                      region="main"
                      statusBar
                      placement={detail}
                      sizing="bounded-height"
                    />
                  </PopoverWidthContext>
                </UiScopeActivity>
              </ViewActivityContext>
            </Popover.Body>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};
