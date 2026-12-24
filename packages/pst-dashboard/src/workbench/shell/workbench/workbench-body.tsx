import { Box, Flex, Grid } from "@chakra-ui/react";
import { ResizableSplitLayout } from "@pstdio/ui";
import { useContext } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore, WorkbenchRegionSize } from "../../model";
import { WorkbenchFocusRegion } from "../focus/focus-region";
import { WorkbenchNavChrome } from "../header/workbench-nav-chrome";
import { WorkbenchMenuHeaderProvider } from "../panel-menu/floating-menu-context";
import { WorkbenchPanelMenuLayout } from "../panel-menu/panel-menu";
import { WorkbenchPanelDropFrame } from "../region/panel-drop-frame";
import { WorkbenchRegion } from "../region/region";
import { WorkbenchMainTabTray } from "../region/region-tabs";
import { useTabDrag, WorkbenchTabDropTarget } from "../region/tab-drag-context";
import { usePanelPolicy } from "../shared/use-panel-policy";
import { useWorkbenchModeRegionSettings } from "../shared/use-workbench-mode-region-settings";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { usePanelResizePreview, ViewActivityContext, ViewPreviewContext } from "../shared/view-activity-context";
import { workbenchBackgrounds } from "../theme/workbench-theme-background";
import { useWorkbenchArrangement } from "../workbench/use-workbench-arrangement";
import { CONTENT_MIN_SIZE_PX, SECONDARY_PANEL_SIZE } from "./panel-default-sizes";
import { useAttachedPanelSize } from "./use-attached-panel-size";
import { WorkbenchChrome } from "./use-initial-resource";
import { useWorkbenchMainPanels } from "./use-workbench-main-panels";
import { WorkbenchSecondaryPanel } from "./workbench-secondary-panel";

interface WorkbenchBodyProps {
  workbench: WorkbenchCore;
  hasNav: boolean;
  panelControls: boolean;
  fullscreenControlsInTitleBar: boolean;
}

const SECONDARY_PANEL_CONTENT_MIN_SIZE_PX = 240;

const resolveRegionSize = (
  regionSize: WorkbenchRegionSize | undefined,
  persistedSize: number | undefined,
  fallback: Required<WorkbenchRegionSize>,
) => ({
  defaultPx: persistedSize ?? regionSize?.defaultPx ?? fallback.defaultPx,
  minPx: regionSize?.minPx ?? fallback.minPx,
  maxPx: regionSize ? regionSize.maxPx : fallback.maxPx,
});

export const WorkbenchBody = (props: WorkbenchBodyProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, hasNav, panelControls, fullscreenControlsInTitleBar } = props;
  const active = useContext(ViewActivityContext);
  const secondaryPreview = usePanelResizePreview(active);
  const { activePanel, panelDrop } = useTabDrag();
  const arrangement = useWorkbenchArrangement(workbench);
  const position = activePanel === "secondary" && panelDrop ? panelDrop : arrangement.secondary;
  const policy = usePanelPolicy(workbench, "secondary");
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  const pageId = useWorkbenchStore(workbench.pages.store, (state) => state.activePageId);
  const modeSettings = useWorkbenchModeRegionSettings(workbench, "secondary");
  const panels = useWorkbenchMainPanels(workbench);
  const { hasMainHeader, secondaryPanel } = panels;
  const secondaryVisible = !fullscreen && secondaryPanel.has && !secondaryPanel.collapsed;
  const persistedSecondarySize = useWorkbenchStore(
    workbench.layout.store,
    (state) => state.layout.regions.secondary.size,
  );
  const sideSize = useAttachedPanelSize(workbench);
  const movingToSide = position === "left" || position === "right";
  const secondaryPanelSize = movingToSide
    ? sideSize
    : resolveRegionSize(
        modeSettings?.size ?? workbench.layout.getRegionSize("secondary"),
        persistedSecondarySize,
        SECONDARY_PANEL_SIZE,
      );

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
      <WorkbenchRegion workbench={workbench} region="main" title={translate("main")} />
    </WorkbenchFocusRegion>
  );
  const mainPanelWithMenus = (
    <WorkbenchPanelMenuLayout workbench={workbench} panel="main">
      {mainRegion}
    </WorkbenchPanelMenuLayout>
  );

  const mainContent = (
    <WorkbenchMenuHeaderProvider workbench={workbench} panel="main">
      <Grid
        data-workbench-panel="main"
        data-workbench-page={pageId}
        gridTemplateRows="auto minmax(0, 1fr)"
        h="full"
        minH="0"
        minW="0"
        w="full"
        bg={workbenchBackgrounds.main}
        layerStyle="panel"
        position="relative"
      >
        <WorkbenchChrome>
          <WorkbenchNavChrome
            workbench={workbench}
            hasNav={hasNav}
            hasMainHeader={hasMainHeader}
            panelControls={panelControls}
            fullscreenControlsInTitleBar={fullscreenControlsInTitleBar}
          />
        </WorkbenchChrome>
        <WorkbenchTabDropTarget region="main" />
        <Flex gridRow="2" direction="column" h="full" minH="0" minW="0" overflow="hidden">
          <WorkbenchChrome>{!fullscreen ? <WorkbenchMainTabTray workbench={workbench} /> : null}</WorkbenchChrome>
          <Box flex="1" minH="0" minW="0" overflow="hidden">
            {mainPanelWithMenus}
          </Box>
        </Flex>
      </Grid>
    </WorkbenchMenuHeaderProvider>
  );

  return (
    <WorkbenchPanelDropFrame workbench={workbench} region="secondary">
      <ResizableSplitLayout
        as="main"
        minH="0"
        minW="0"
        resizableSide={position}
        previewingPlacement={arrangement.previewingPlacement}
        contentPanel={mainContent}
        resizablePanel={
          <ViewActivityContext value={active && secondaryVisible}>
            <ViewPreviewContext value={secondaryPreview.previewing}>
              <WorkbenchChrome>
                <WorkbenchSecondaryPanel workbench={workbench} hasSecondaryHeader={secondaryPanel.hasHeader} />
              </WorkbenchChrome>
            </ViewPreviewContext>
          </ViewActivityContext>
        }
        collapsed={!secondaryVisible}
        resizable={policy.resizable}
        collapsible={policy.canClose && secondaryPanel.collapsible}
        reopenOnDrag={!fullscreen && secondaryPanel.has && policy.canOpen}
        defaultSizePx={secondaryPanelSize.defaultPx}
        minSizePx={secondaryPanelSize.minPx}
        maxSizePx={secondaryPanelSize.maxPx}
        contentMinSizePx={movingToSide ? CONTENT_MIN_SIZE_PX : SECONDARY_PANEL_CONTENT_MIN_SIZE_PX}
        resizeLabel={translate("resizeSecondaryPanel")}
        onReopenPreview={() => secondaryPreview.beginPreview()}
        onSizeChange={(height) => workbench.shell.setRegionSize("secondary", height)}
        onCollapsedChange={secondaryPanel.onCollapsedChange}
      />
    </WorkbenchPanelDropFrame>
  );
};
