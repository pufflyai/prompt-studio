import { Box, Stack } from "@chakra-ui/react";
import { createPortal } from "react-dom";
import type { WorkbenchCore } from "../../model";
import { WorkbenchPanelMenuLayout } from "../panel-menu/panel-menu";
import { WorkbenchRegion } from "../region/region";
import { WorkbenchRegionTabs } from "../region/region-tabs";

interface WorkbenchSidePanelRegionPortalProps {
  workbench: WorkbenchCore;
  sidePanelHost: HTMLDivElement | null;
}

export const WorkbenchSidePanelRegionPortal = (props: WorkbenchSidePanelRegionPortalProps) => {
  const { workbench, sidePanelHost } = props;

  if (!sidePanelHost) return null;

  return createPortal(
    <Stack gap="0" flex="1" minH="0" h="full">
      <WorkbenchPanelMenuLayout workbench={workbench} panel="side">
        <WorkbenchRegion workbench={workbench} region="side" title="Side Panel" transparent />
      </WorkbenchPanelMenuLayout>
    </Stack>,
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
    <Box alignItems="center" display="flex" flex="1" h="full" minW="0" overflow="hidden" w="full">
      <WorkbenchRegionTabs workbench={workbench} region="side" />
      {hasSideHeader ? (
        <Box flex="1" h="full" minW="0" overflow="hidden">
          <WorkbenchRegion workbench={workbench} region="side-header" title="Side Panel header" transparent />
        </Box>
      ) : null}
    </Box>
  );
};
