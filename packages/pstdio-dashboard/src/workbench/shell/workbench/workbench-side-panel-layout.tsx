import { useContext } from "react";
import { createPortal } from "react-dom";
import type { WorkbenchCore } from "../../model";
import { WorkbenchPanelMenuLayout } from "../panel-menu/panel-menu";
import { WorkbenchRegion } from "../region/region";
import { WorkbenchRegionTabs } from "../region/region-tabs";
import { ViewActivityContext } from "../shared/view-activity-context";

interface WorkbenchSidePanelRegionPortalProps {
  workbench: WorkbenchCore;
  sidePanelHost: HTMLDivElement | null;
  visible: boolean;
}

export const WorkbenchSidePanelRegionPortal = (props: WorkbenchSidePanelRegionPortalProps) => {
  const { workbench, sidePanelHost, visible } = props;
  const active = useContext(ViewActivityContext) && visible;

  if (!sidePanelHost) return null;

  return createPortal(
    <ViewActivityContext value={active}>
      <div className="dashboard-stack" style={{ gap: 0, flex: "1", minHeight: 0, height: "100%" }}>
        <WorkbenchPanelMenuLayout workbench={workbench} panel="side">
          <WorkbenchRegion workbench={workbench} region="side" title="Side Panel" transparent />
        </WorkbenchPanelMenuLayout>
      </div>
    </ViewActivityContext>,
    sidePanelHost,
  );
};

interface WorkbenchSidePanelRegionHeaderProps {
  workbench: WorkbenchCore;
  hasSideHeader: boolean;
}

export const WorkbenchSidePanelRegionHeader = (props: WorkbenchSidePanelRegionHeaderProps) => {
  const { workbench, hasSideHeader } = props;

  return (
    <div
      className="dashboard-row"
      style={{ flex: "1", height: "100%", minWidth: 0, overflow: "hidden", width: "100%" }}
    >
      <WorkbenchRegionTabs workbench={workbench} region="side" />
      {hasSideHeader ? (
        <div style={{ flex: "1", height: "100%", minWidth: 0, overflow: "hidden" }}>
          <WorkbenchRegion workbench={workbench} region="side-header" title="Side Panel header" transparent />
        </div>
      ) : null}
    </div>
  );
};
