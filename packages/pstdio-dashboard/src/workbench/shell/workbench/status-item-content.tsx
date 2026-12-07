import { UiScopeActivity, useUiPortalContainer, useUiScope } from "@pstdio/ui";
import { Popover, PopoverContent } from "@ui-sdk/react/popover";
import { type ReactNode, useState } from "react";
import type { WorkbenchCore, WorkbenchStatusBarSlot, WorkbenchWidgetPlacement } from "../../model";
import { WorkbenchWidgetHost } from "../region/widget-host";
import { ViewActivityContext } from "../shared/view-activity-context";
import "./status-item-content.css";

interface StatusItemPopoverProps {
  workbench: WorkbenchCore;
  placement: WorkbenchWidgetPlacement;
  viewId: string;
  slot: WorkbenchStatusBarSlot;
  open: boolean;
  onOpenChange(open: boolean): void;
  children: ReactNode;
}

const statusPopoverAlign = { leading: "start", center: "center", trailing: "end" } as const;

export const StatusItemPopover = (props: StatusItemPopoverProps) => {
  const { workbench, placement, viewId, slot, open, onOpenChange, children } = props;
  const container = useUiPortalContainer();
  const active = useUiScope()?.active ?? true;
  const [visited, setVisited] = useState(open);
  const visible = active && open;
  const detail = {
    ...placement,
    widgetId: JSON.stringify(["status-popover", placement.widgetId]),
    contributionId: viewId,
    viewId,
    title: workbench.views.getView(viewId)?.title,
  };
  return (
    <Popover
      container={container}
      open={visible}
      onOpenChange={(next) => {
        if (!active) return;
        if (next) setVisited(true);
        onOpenChange(next);
      }}
    >
      {children}
      <PopoverContent
        className="workbench-status-popover"
        aria-label={detail.title}
        side="top"
        align={statusPopoverAlign[slot]}
        sideOffset={4}
        initialFocus="content"
        keepMounted={visited}
      >
        <ViewActivityContext value={visible}>
          <UiScopeActivity active={visible}>
            <WorkbenchWidgetHost
              workbench={workbench}
              region="main"
              statusBar
              placement={detail}
              sizing="bounded-height"
            />
          </UiScopeActivity>
        </ViewActivityContext>
      </PopoverContent>
    </Popover>
  );
};
