import { Box } from "@chakra-ui/react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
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
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, hasSecondaryHeader } = props;
  const policy = usePanelPolicy(workbench, "secondary");

  return (
    <WorkbenchFocusRegion
      workbench={workbench}
      region="secondary"
      data-workbench-panel="secondary"
      data-workbench-region="secondary"
      as="section"
      bg={workbenchBackgrounds.main}
      layerStyle="panel"
      flex="1"
      h="full"
      minH="0"
      minW="0"
      overflow="hidden"
      display="flex"
      flexDirection="column"
      w="full"
      position="relative"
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
        <Box display={hasSecondaryHeader ? "block" : "none"} flex="1" h="full" minW="0" overflow="hidden">
          <WorkbenchRegion workbench={workbench} region="secondary-header" title={translate("secondaryPanelHeader")} />
        </Box>
      </PanelHeader>
      <WorkbenchTabDropTarget region="secondary" visible={policy.open} />
      <Box flex="1" minH="0" minW="0" overflow="hidden">
        <WorkbenchPanelMenuLayout workbench={workbench} panel="secondary">
          <WorkbenchRegion workbench={workbench} region="secondary" title={translate("secondaryPanel")} />
        </WorkbenchPanelMenuLayout>
      </Box>
    </WorkbenchFocusRegion>
  );
};
