import { type ReactNode, useRef } from "react";
import type { WorkbenchCore, WorkbenchPanelRegion } from "../../model";
import { menuHeaderPositions } from "../../model/controllers/panel-menus/menu-header-settings";
import { useFloatingMenu } from "../panel-menu/floating-menu-context";
import { useWorkbenchActivePanel } from "../shared/use-workbench-active-panel";
import { WorkbenchContentHeader } from "./content-header";
import { useMenuHeaderDrag } from "./use-menu-header-drag";
import { useMenuHeaderSettings } from "./use-menu-header-settings";

/** One dock surrounds the view and all of its menus. Its DOM order never changes. */
export const WorkbenchMenuHeaderLayout = (props: {
  workbench: WorkbenchCore;
  panel: WorkbenchPanelRegion;
  children: ReactNode;
}) => {
  const { workbench, panel, children } = props;
  const owner = useWorkbenchActivePanel(workbench, panel);
  const { settings, configure } = useMenuHeaderSettings(workbench, owner);
  const root = useRef<HTMLDivElement>(null);
  const menu = useFloatingMenu();
  const { dragging, handlers } = useMenuHeaderDrag(root, (position) => void configure({ position }));
  const direction = { top: "column", bottom: "column-reverse", left: "row", right: "row-reverse" } as const;
  return (
    <div
      ref={root}
      style={{
        display: "flex",
        position: "relative",
        flexDirection: menu.page ? "column" : direction[settings.position],
        height: "100%",
        width: "100%",
        minHeight: 0,
        minWidth: 0,
      }}
    >
      {!menu.page ? (
        <WorkbenchContentHeader workbench={workbench} panel={panel} compact={menu.compact} dockDrag={handlers} />
      ) : null}
      <div
        ref={menu.bounds}
        data-workbench-menu-bounds={panel}
        style={{ flex: "1", minHeight: 0, minWidth: 0, overflow: "hidden" }}
      >
        {children}
      </div>
      {dragging
        ? menuHeaderPositions.map((position) => {
            const horizontal = position === "top" || position === "bottom";
            return (
              <div
                className="workbench-header-drop dashboard-label-caption"
                key={position}
                data-menu-header-drop={position}
                style={{ [position]: 0, width: horizontal ? "100%" : "2rem", height: horizontal ? "2rem" : "100%" }}
              >
                {position}
              </div>
            );
          })
        : null}
    </div>
  );
};
