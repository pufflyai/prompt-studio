import { Panel } from "@pstdio/ui-core/workbench";
import type { WorkbenchCore } from "../../model";
import { WorkbenchFocusRegion } from "../focus/focus-region";
import { WorkbenchNavChrome } from "../header/workbench-nav-chrome";
import { WorkbenchMenuHeaderProvider } from "../panel-menu/floating-menu-context";
import { WorkbenchPanelMenuLayout } from "../panel-menu/panel-menu";
import { WorkbenchRegion } from "../region/region";
import { WorkbenchMainTabTray } from "../region/region-tabs";
import { WorkbenchTabDropTarget } from "../region/tab-drag-context";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { workbenchBackgrounds } from "../theme/workbench-theme-background";

interface WorkbenchBodyProps {
  workbench: WorkbenchCore;
  hasNav: boolean;
  hasMainHeader: boolean;
  panelControls: boolean;
  fullscreenControlsInTitleBar: boolean;
}

export const WorkbenchBody = (props: WorkbenchBodyProps) => {
  const { workbench, hasNav, hasMainHeader, panelControls, fullscreenControlsInTitleBar } = props;
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  const pageId = useWorkbenchStore(workbench.pages.store, (state) => state.activePageId);
  const mainRegion = (
    <WorkbenchFocusRegion
      workbench={workbench}
      region="main"
      data-workbench-region="main"
      style={{
        backgroundColor: workbenchBackgrounds.main,
        flex: "1",
        height: "100%",
        minHeight: 0,
        minWidth: 0,
        width: "100%",
        overflow: "hidden",
      }}
    >
      <WorkbenchRegion workbench={workbench} region="main" title="Main" />
    </WorkbenchFocusRegion>
  );
  const mainPanelWithMenus = (
    <WorkbenchPanelMenuLayout workbench={workbench} panel="main">
      {mainRegion}
    </WorkbenchPanelMenuLayout>
  );

  return (
    <Panel tabRegion="main">
      <WorkbenchMenuHeaderProvider workbench={workbench} panel="main">
        <main
          data-workbench-panel="main"
          data-workbench-page={pageId}
          style={{
            display: "grid",
            gridTemplateRows: "auto minmax(0, 1fr)",
            height: "100%",
            minHeight: 0,
            minWidth: 0,
            width: "100%",
            backgroundColor: workbenchBackgrounds.main,
            position: "relative",
          }}
        >
          <WorkbenchNavChrome
            workbench={workbench}
            hasNav={hasNav}
            hasMainHeader={hasMainHeader}
            panelControls={panelControls}
            fullscreenControlsInTitleBar={fullscreenControlsInTitleBar}
          />
          <WorkbenchTabDropTarget region="main" />
          <div
            className="dashboard-stack"
            style={{ gridRow: "2", height: "100%", minHeight: 0, minWidth: 0, overflow: "hidden" }}
          >
            {!fullscreen ? <WorkbenchMainTabTray workbench={workbench} /> : null}
            <div style={{ flex: "1", minHeight: 0, minWidth: 0, overflow: "hidden" }}>{mainPanelWithMenus}</div>
          </div>
        </main>
      </WorkbenchMenuHeaderProvider>
    </Panel>
  );
};
