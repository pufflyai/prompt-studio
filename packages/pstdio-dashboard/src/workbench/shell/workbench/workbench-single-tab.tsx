import { type ReactNode, useLayoutEffect } from "react";
import type { WorkbenchCore, WorkbenchPanelRegion } from "../../model";
import { workbenchSingleTabContextKey } from "../../model/workbench-built-ins";
import { WorkbenchKeybindingDispatcher } from "../keybindings/workbench-keybinding-dispatcher";
import { RegionScrollArea } from "../region/region-scroll-area";
import { WorkbenchWidgetHost } from "../region/widget-host";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { workbenchBackgrounds } from "../theme/workbench-theme-background";
import { WorkbenchOverlayLayer } from "./overlay-layer";

interface WorkbenchSingleTabProps {
  workbench: WorkbenchCore;
  titleBar?: ReactNode;
  region: WorkbenchPanelRegion;
  widgetId?: string;
  fallback?: ReactNode;
}

export const WorkbenchSingleTab = (props: WorkbenchSingleTabProps) => {
  const { workbench, titleBar, region, widgetId, fallback } = props;
  const placement = useWorkbenchStore(workbench.layout.store, ({ layout }) =>
    layout.regions[region].widgets.find((tab) => tab.widgetId === widgetId),
  );
  const headerViewId = useWorkbenchStore(workbench.views.store, () =>
    placement?.viewId ? workbench.views.getView(placement.viewId)?.header?.viewId : undefined,
  );
  useLayoutEffect(() => {
    // A detached window cannot display resources opened outside its restored tab.
    const scope = workbench.context.createScope(workbenchSingleTabContextKey);
    scope.set(workbenchSingleTabContextKey, true);
    return () => scope.dispose();
  }, [workbench]);
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        backgroundColor: workbenchBackgrounds.main,
        color: "var(--ui-foreground)",
      }}
    >
      {titleBar}
      {placement && headerViewId && (
        <div style={{ display: "flex", minWidth: 0, flexShrink: "0" }}>
          <WorkbenchWidgetHost
            workbench={workbench}
            placement={placement}
            viewId={headerViewId}
            region={region}
            visible
          />
        </div>
      )}
      <main style={{ display: "flex", flex: "1", minHeight: 0, minWidth: 0, position: "relative" }}>
        {placement ? (
          <RegionScrollArea>
            <WorkbenchWidgetHost
              workbench={workbench}
              placement={placement}
              region={region}
              visible
              placementOpen
              placementSelected
            />
          </RegionScrollArea>
        ) : (
          fallback
        )}
        <WorkbenchOverlayLayer workbench={workbench} />
      </main>
      <WorkbenchKeybindingDispatcher workbench={workbench} />
    </div>
  );
};
