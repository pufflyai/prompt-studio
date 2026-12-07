import { UiScopeActivity } from "@pstdio/ui";
import type { WorkbenchCore, WorkbenchRegion } from "../../model";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { useRetainedViewPlacements } from "./use-retained-view-placements";
import { WorkbenchWidgetHost } from "./widget-host";

export const useModeChrome = (workbench: WorkbenchCore, region: WorkbenchRegion) =>
  useWorkbenchStore(workbench.modes.store, (state) => {
    const mode = state.activeModeId ? state.modes[state.activeModeId] : undefined;
    if (region !== "nav" && region !== "sidenav" && region !== "activity" && region !== "status") return undefined;
    return mode?.chrome?.[region];
  });

export const ModeChromeView = (props: { workbench: WorkbenchCore; viewId?: string; region: WorkbenchRegion }) => {
  const { workbench, viewId, region } = props;
  const placements = useRetainedViewPlacements(
    workbench,
    viewId ? [{ widgetId: viewId, contributionId: viewId, viewId, closable: false }] : [],
  );
  return (
    <div
      style={{ height: "100%", width: "100%", minHeight: 0, position: "relative", display: viewId ? "block" : "none" }}
    >
      {placements.map((placement) => (
        <div
          key={placement.widgetId}
          inert={placement.viewId !== viewId}
          style={{ position: "absolute", inset: 0, display: placement.viewId === viewId ? "flex" : "none" }}
        >
          <UiScopeActivity active={placement.viewId === viewId}>
            <WorkbenchWidgetHost
              workbench={workbench}
              region={region}
              placement={placement}
              visible={placement.viewId === viewId}
            />
          </UiScopeActivity>
        </div>
      ))}
    </div>
  );
};
