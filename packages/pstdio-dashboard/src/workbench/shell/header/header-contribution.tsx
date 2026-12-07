import { PANEL_HEADER_CONTROL_SIZE, Tooltip, useUiPortalContainer } from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { useState } from "react";
import type { WorkbenchPanelRegion } from "../../model";
import type { MenuHeaderPosition } from "../../model/controllers/panel-menus/menu-header-settings";
import { usePanelViewSlot } from "../region/panel-view-hosts";
import { WorkbenchIcon } from "../shared/icon";
import { ViewActivityContext } from "../shared/view-activity-context";

const HeaderSlot = (props: { panel: WorkbenchPanelRegion; popup?: boolean }) => {
  const slot = usePanelViewSlot(props.panel, props.popup ? "page-header" : "header");
  return (
    <div
      data-workbench-header-panel={props.panel}
      ref={slot.ref}
      className="dashboard-row"
      style={{ height: "100%", width: "100%", minWidth: 0, minHeight: 0 }}
    />
  );
};

/** Both destinations stay connected so docking a live guest does not remount it. */
export const WorkbenchHeaderContribution = (props: { panel: WorkbenchPanelRegion; position: MenuHeaderPosition }) => {
  const { panel, position } = props;
  const popup = position === "left" || position === "right";
  const [open, setOpen] = useState(false);
  const container = useUiPortalContainer();
  const icon = <WorkbenchIcon name="SlidersHorizontal" size={14} />;
  return (
    <>
      <div
        style={{ display: popup ? "none" : "flex", alignItems: "center", height: "100%", width: "100%", minWidth: 0 }}
      >
        <ViewActivityContext value={!popup}>
          <HeaderSlot panel={panel} />
        </ViewActivityContext>
      </div>
      <div style={{ display: popup ? "flex" : "none" }}>
        <Popover container={container} open={popup && open} onOpenChange={setOpen}>
          <Tooltip content="View controls" disabled={popup && open}>
            <PopoverTrigger
              render={
                <Button
                  aria-label="View controls"
                  data-size={PANEL_HEADER_CONTROL_SIZE}
                  data-variant="ghost"
                  data-dashboard-icon-button=""
                >
                  {icon}
                </Button>
              }
            />
          </Tooltip>
          <PopoverContent
            aria-label="View controls"
            // The retained guest moves into this slot as the popup opens.
            initialFocus="content"
            keepMounted
            side={position === "left" ? "right" : "left"}
            align="start"
            style={{
              width: "420px",
              maxWidth: "calc(100vw - 32px)",
              height: "2.5rem",
              padding: "var(--pstdio-space-xs)",
            }}
          >
            <ViewActivityContext value={popup && open}>
              <HeaderSlot panel={panel} popup />
            </ViewActivityContext>
          </PopoverContent>
        </Popover>
      </div>
    </>
  );
};
