import { Box } from "@chakra-ui/react";
import { ScopedPopover as Popover, PopoverHeader, Portal, UiScopeActivity } from "@pstdio/ui";
import { PopoverWidthContext } from "pst-extensions/bridge/host";
import { type ReactNode, useState } from "react";
import type { WorkbenchCore, WorkbenchStatusBarSlot, WorkbenchWidgetPlacement } from "../../model";
import { WorkbenchWidgetHost } from "../region/widget-host";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchStore } from "../shared/use-workbench-store";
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
  const view = useWorkbenchStore(workbench.views.store, () => workbench.views.getView(viewId));
  const headerViewId = view?.header?.viewId;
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
            {/* A view with header controls gets a titled header, like the panel tab it replaces. */}
            {headerViewId ? (
              <PopoverHeader
                icon={view?.icon ? <WorkbenchIcon name={view.icon} size={16} /> : null}
                title={<Popover.Title>{view?.title}</Popover.Title>}
                flexShrink="0"
                actions={
                  <Box display="flex" minW="0">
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
                  </Box>
                }
              />
            ) : null}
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
