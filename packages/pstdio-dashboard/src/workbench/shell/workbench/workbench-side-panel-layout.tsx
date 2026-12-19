import { Box, Stack } from "@chakra-ui/react";
import { ResizableSplitLayout } from "@pstdio/ui";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { WorkbenchPanelMenuLayout } from "../panel-menu/panel-menu";
import { WorkbenchPanelDropFrame } from "../region/panel-drop-frame";
import { WorkbenchRegion } from "../region/region";
import { WorkbenchRegionTabs } from "../region/region-tabs";
import { usePanelPolicy } from "../shared/use-panel-policy";
import { useWorkbenchModeRegionSettings } from "../shared/use-workbench-mode-region-settings";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { WorkbenchAttachedSidePanel } from "../side-panel/side-panel";
import { ATTACHED_PANEL_DEFAULT_SIZE_PX } from "./panel-default-sizes";

const ATTACHED_PANEL_MIN_SIZE_PX = 320;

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

interface WorkbenchAttachedSidePanelLayoutProps {
  workbench: WorkbenchCore;
  attached: boolean;
  contentPanel: ReactNode;
  contentMinSizePx: number;
  header: ReactNode;
  onAttachedSlotChange: (slot: HTMLDivElement | null) => void;
  onReopenPreview?: () => (() => void) | undefined;
}

export const WorkbenchAttachedSidePanelLayout = (props: WorkbenchAttachedSidePanelLayoutProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, attached, contentPanel, contentMinSizePx, header, onAttachedSlotChange, onReopenPreview } = props;
  const position = useWorkbenchStore(workbench.layout.store, () => workbench.shell.getArrangement().side);
  const policy = usePanelPolicy(workbench, "side");
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  const persistedSize = useWorkbenchStore(workbench.layout.store, (state) => state.layout.regions.side.size);
  const modeSettings = useWorkbenchModeRegionSettings(workbench, "side");
  const size = modeSettings?.size ?? workbench.layout.getRegionSize("side");
  const collapsible = modeSettings?.collapsible ?? workbench.layout.getRegionCollapsible("side");

  return (
    <WorkbenchPanelDropFrame workbench={workbench} region="side">
      <ResizableSplitLayout
        h="full"
        minH="0"
        minW="0"
        w="full"
        resizableSide={position}
        contentPanel={contentPanel}
        resizablePanel={
          <WorkbenchAttachedSidePanel workbench={workbench} contentSlotRef={onAttachedSlotChange} header={header} />
        }
        collapsed={!attached}
        defaultSizePx={persistedSize ?? size?.defaultPx ?? ATTACHED_PANEL_DEFAULT_SIZE_PX}
        minSizePx={size?.minPx ?? ATTACHED_PANEL_MIN_SIZE_PX}
        maxSizePx={size?.maxPx}
        resizable={policy.resizable}
        collapsible={policy.canClose && collapsible}
        reopenOnDrag={!fullscreen && !policy.open && policy.canOpen}
        onReopenPreview={onReopenPreview}
        onSizeChange={(width) => workbench.shell.setRegionSize("side", width)}
        contentMinSizePx={contentMinSizePx}
        resizeLabel={translate("resizeSidePanel")}
        onCollapsedChange={(collapsed) => workbench.shell.setRegionOpen("side", !collapsed)}
      />
    </WorkbenchPanelDropFrame>
  );
};
