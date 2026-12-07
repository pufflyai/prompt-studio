import { type ResourceContextAction, ResourceContextMenu } from "@pstdio/ui";
import { NavigationTrack, Panel } from "@pstdio/ui/workbench";
import type { WorkbenchCore } from "../../model";
import { useNavigationDepth } from "../../navigation/use-navigation-depth";
import { WorkbenchFocusRegion } from "../focus/focus-region";
import { useSystemActivityStatusItem } from "../notifications/system-errors";
import { useModeChrome } from "../region/mode-chrome";
import { usePanelDragSurface, usePanelPositionActions } from "../region/panel-position-controls";
import { WorkbenchRegion } from "../region/region";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { useSidenavReturnFocus } from "./use-sidenav-return-focus";
import { useStatusBarVisibility } from "./use-status-bar-visibility";
import { WorkbenchStatusBarItems } from "./workbench-status-bar-items";

interface WorkbenchSidenavProps {
  workbench: WorkbenchCore;
  contextActions: ResourceContextAction[];
}

export const WorkbenchSidenav = (props: WorkbenchSidenavProps) => {
  const { workbench, contextActions } = props;
  const depth = useNavigationDepth(workbench);
  const { viewport, rememberFocus } = useSidenavReturnFocus(workbench, depth);
  const drag = usePanelDragSurface(workbench, "sidenav");
  const positionActions = usePanelPositionActions(workbench, "sidenav");

  return (
    <ResourceContextMenu actions={[...contextActions, ...positionActions]} closeOnSelect={false} keepMountedWhenEmpty>
      <Panel navigation>
        <div {...drag} className="workbench-navigation-host">
          <WorkbenchFocusRegion
            workbench={workbench}
            region="sidenav"
            data-workbench-region="sidenav"
            as="aside"
            style={{
              display: "flex",
              flexDirection: "column",
              height: "100%",
              minHeight: 0,
              minWidth: 0,
              overflow: "hidden",
              width: "100%",
            }}
          >
            <div ref={viewport} className="workbench-navigation-viewport" onFocusCapture={rememberFocus}>
              <NavigationTrack depth={depth}>
                <div className="workbench-navigation-page">
                  <WorkbenchRegion workbench={workbench} region="sidenav" title="Sidenav" />
                </div>
              </NavigationTrack>
            </div>
          </WorkbenchFocusRegion>
        </div>
      </Panel>
    </ResourceContextMenu>
  );
};

interface WorkbenchRegionPanelProps {
  workbench: WorkbenchCore;
  visible?: boolean;
}

export const WORKBENCH_STATUS_BAR_HEIGHT = "2rem";

export const WorkbenchActivityBar = (props: WorkbenchRegionPanelProps) => {
  const { workbench } = props;
  const drag = usePanelDragSurface(workbench, "activity");
  const positionActions = usePanelPositionActions(workbench, "activity");
  const edge = useWorkbenchStore(workbench.layout.store, () => workbench.shell.getArrangement().activity);
  const horizontal = edge === "top" || edge === "bottom";

  return (
    <ResourceContextMenu actions={positionActions}>
      <div
        {...drag}
        style={{
          display: props.visible === false ? "none" : "block",
          flexShrink: 0,
          height: horizontal ? "3.5rem" : "100%",
          width: horizontal ? "100%" : "3.5rem",
        }}
      >
        <WorkbenchFocusRegion
          workbench={workbench}
          region="activity"
          data-workbench-region="activity"
          as="nav"
          style={{
            display: props.visible === false ? "none" : "block",
            flexShrink: 0,
            height: "100%",
            minHeight: 0,
            overflow: "hidden",
            width: "100%",
          }}
        >
          <WorkbenchRegion workbench={workbench} region="activity" title="Activity bar" />
        </WorkbenchFocusRegion>
      </div>
    </ResourceContextMenu>
  );
};

interface WorkbenchStatusBarProps extends WorkbenchRegionPanelProps {
  leftInset?: "0" | "panel-gap";
  floating?: boolean;
}

export const WorkbenchStatusBar = (props: WorkbenchStatusBarProps) => {
  const { workbench, leftInset = "panel-gap", floating = false } = props;
  const { hasStatusContent } = useStatusBarVisibility(workbench);
  const visible = props.visible !== false && hasStatusContent;
  const chrome = useModeChrome(workbench, "status");
  const systemNoticeAnnouncement = useSystemActivityStatusItem(workbench, props.visible !== false);

  return (
    <WorkbenchFocusRegion
      workbench={workbench}
      region="status"
      data-workbench-region="status"
      as="footer"
      style={{
        display: visible ? "block" : "none",
        backgroundColor: floating ? undefined : "var(--ui-background)",
        position: floating ? "absolute" : "relative",
        bottom: floating ? 0 : undefined,
        insetInline: floating ? 0 : undefined,
        zIndex: floating ? 10 : undefined,
        pointerEvents: floating ? "none" : undefined,
        flexShrink: 0,
        height: WORKBENCH_STATUS_BAR_HEIGHT,
        minHeight: 0,
        minWidth: 0,
        overflow: "hidden",
      }}
    >
      <span role="status" className="dashboard-visually-hidden">
        {systemNoticeAnnouncement}
      </span>
      <div className="workbench-status-bar" style={{ marginLeft: leftInset === "0" ? 0 : "var(--pstdio-space-xs)" }}>
        <WorkbenchStatusBarItems workbench={workbench} chrome={chrome} visible={visible} />
      </div>
    </WorkbenchFocusRegion>
  );
};
