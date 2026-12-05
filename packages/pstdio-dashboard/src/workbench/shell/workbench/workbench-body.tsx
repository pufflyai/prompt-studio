import { Box, Flex, Grid } from "@chakra-ui/react";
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
      bg={workbenchBackgrounds.main}
      flex="1"
      h="full"
      minH="0"
      minW="0"
      w="full"
      overflow="hidden"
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
        <Grid
          as="main"
          data-workbench-panel="main"
          data-workbench-page={pageId}
          gridTemplateRows="auto minmax(0, 1fr)"
          h="full"
          minH="0"
          minW="0"
          w="full"
          bg={workbenchBackgrounds.main}
          position="relative"
        >
          <WorkbenchNavChrome
            workbench={workbench}
            hasNav={hasNav}
            hasMainHeader={hasMainHeader}
            panelControls={panelControls}
            fullscreenControlsInTitleBar={fullscreenControlsInTitleBar}
          />
          <WorkbenchTabDropTarget region="main" />
          <Flex gridRow="2" direction="column" h="full" minH="0" minW="0" overflow="hidden">
            {!fullscreen ? <WorkbenchMainTabTray workbench={workbench} /> : null}
            <Box flex="1" minH="0" minW="0" overflow="hidden">
              {mainPanelWithMenus}
            </Box>
          </Flex>
        </Grid>
      </WorkbenchMenuHeaderProvider>
    </Panel>
  );
};
