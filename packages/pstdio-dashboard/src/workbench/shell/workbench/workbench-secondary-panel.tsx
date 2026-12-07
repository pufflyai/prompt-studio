import { Panel } from "@pstdio/ui-core/workbench";
import type { WorkbenchCore } from "../../model";
import { WorkbenchFocusRegion } from "../focus/focus-region";
import { WorkbenchPanelMenuLayout } from "../panel-menu/panel-menu";
import { PanelHeader } from "../region/panel-header";
import { WorkbenchRegion } from "../region/region";
import { WorkbenchRegionTabs } from "../region/region-tabs";
import { WorkbenchTabDropTarget } from "../region/tab-drag-context";
import { usePanelPolicy } from "../shared/use-panel-policy";
import { workbenchBackgrounds } from "../theme/workbench-theme-background";

interface WorkbenchSecondaryPanelProps {
  workbench: WorkbenchCore;
  hasSecondaryHeader: boolean;
}

export const WorkbenchSecondaryPanel = (props: WorkbenchSecondaryPanelProps) => {
  const { workbench, hasSecondaryHeader } = props;
  const policy = usePanelPolicy(workbench, "secondary");

  return (
    <Panel tabRegion="bottom">
      <WorkbenchFocusRegion
        workbench={workbench}
        region="secondary"
        data-workbench-panel="secondary"
        data-workbench-region="secondary"
        as="section"
        style={{
          backgroundColor: workbenchBackgrounds.main,
          flex: "1",
          height: "100%",
          minHeight: 0,
          minWidth: 0,
          overflow: "hidden",
          display: "flex",
          flexDirection: "column",
          width: "100%",
          position: "relative",
        }}
      >
        <PanelHeader
          workbench={workbench}
          region="secondary"
          data-workbench-panel-header="secondary"
          variant="main"
          bg={workbenchBackgrounds.main}
          position="relative"
          flexShrink={0}
          gap="xs"
          overflow="hidden"
          borderBottomWidth="1px"
          borderColor="border.subtle"
          overflowY="hidden"
        >
          <WorkbenchRegionTabs workbench={workbench} region="secondary" />
          <div
            style={{
              display: hasSecondaryHeader ? "block" : "none",
              flex: "1",
              height: "100%",
              minWidth: 0,
              overflow: "hidden",
            }}
          >
            <WorkbenchRegion workbench={workbench} region="secondary-header" title="Secondary Panel header" />
          </div>
        </PanelHeader>
        <WorkbenchTabDropTarget region="secondary" visible={policy.open} />
        <div style={{ flex: "1", minHeight: 0, minWidth: 0, overflow: "hidden" }}>
          <WorkbenchPanelMenuLayout workbench={workbench} panel="secondary">
            <WorkbenchRegion workbench={workbench} region="secondary" title="Secondary Panel" />
          </WorkbenchPanelMenuLayout>
        </div>
      </WorkbenchFocusRegion>
    </Panel>
  );
};
