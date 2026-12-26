import { Box, Stack } from "@chakra-ui/react";
import { createPortal } from "react-dom";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { WorkbenchPanelMenuLayout } from "../panel-menu/panel-menu";
import { WorkbenchRegion } from "../region/region";
import { WorkbenchRegionTabs } from "../region/region-tabs";
import { usePanelPolicy } from "../shared/use-panel-policy";
import { useWorkbenchModeRegionSettings } from "../shared/use-workbench-mode-region-settings";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { CONTENT_MIN_SIZE_PX } from "./panel-default-sizes";
import { useAttachedPanelSize } from "./use-attached-panel-size";
import type { WorkbenchColumnSplit } from "./workbench-columns";

interface WorkbenchSidePanelRegionPortalProps {
  workbench: WorkbenchCore;
  sidePanelHost: HTMLDivElement | null;
}

export const WorkbenchSidePanelRegionPortal = (props: WorkbenchSidePanelRegionPortalProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, sidePanelHost } = props;

  if (!sidePanelHost) return null;

  return createPortal(
    <Stack gap="0" flex="1" minH="0" h="full">
      <WorkbenchPanelMenuLayout workbench={workbench} panel="side">
        <WorkbenchRegion workbench={workbench} region="side" title={translate("sidePanel")} transparent />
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
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, hasSideHeader } = props;

  return (
    <Box alignItems="center" display="flex" flex="1" h="full" minW="0" overflow="hidden" w="full">
      <WorkbenchRegionTabs workbench={workbench} region="side" />
      {hasSideHeader ? (
        <Box flex="1" h="full" minW="0" overflow="hidden">
          <WorkbenchRegion
            workbench={workbench}
            region="side-header"
            title={translate("sidePanelHeader")}
            transparent
          />
        </Box>
      ) : null}
    </Box>
  );
};

/** Sizing and visibility of the attached Side Panel's column. */
export const useSidePanelSplit = (
  workbench: WorkbenchCore,
  attached: boolean,
  onReopenPreview: () => (() => void) | undefined,
): WorkbenchColumnSplit => {
  const { t: translate } = useWorkbenchTranslation();
  const policy = usePanelPolicy(workbench, "side");
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  const modeSettings = useWorkbenchModeRegionSettings(workbench, "side");
  const size = useAttachedPanelSize(workbench);
  const collapsible = modeSettings?.collapsible ?? workbench.layout.getRegionCollapsible("side");
  return {
    collapsed: !attached,
    defaultSizePx: size.defaultPx,
    minSizePx: size.minPx,
    maxSizePx: size.maxPx,
    resizable: policy.resizable,
    collapsible: policy.canClose && collapsible,
    reopenOnDrag: !fullscreen && !policy.open && policy.canOpen,
    onReopenPreview,
    onSizeChange: (width) => workbench.shell.setRegionSize("side", width),
    contentMinSizePx: CONTENT_MIN_SIZE_PX,
    resizeLabel: translate("resizeSidePanel"),
    onCollapsedChange: (collapsed) => workbench.shell.setRegionOpen("side", !collapsed),
  };
};
