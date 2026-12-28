import { Box, useSlotRecipe, VisuallyHidden } from "@chakra-ui/react";
import { type ResourceContextAction, ResourceContextMenu, TooltipPanel } from "@pstdio/ui";
import { useRef } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { WorkbenchFocusRegion } from "../focus/focus-region";
import { useSystemActivityStatusItem } from "../notifications/system-errors";
import { useModeChrome } from "../region/mode-chrome";
import { usePanelDragSurface, usePanelPositionActions } from "../region/panel-position-controls";
import { WorkbenchRegion } from "../region/region";
import { workbenchBackgrounds } from "../theme/workbench-theme-background";
import { useWorkbenchArrangement } from "../workbench/use-workbench-arrangement";
import { useStatusBarVisibility } from "./use-status-bar-visibility";
import { WorkbenchStatusBarItems } from "./workbench-status-bar-items";

interface WorkbenchSidenavProps {
  workbench: WorkbenchCore;
  contextActions: ResourceContextAction[];
}

export const WorkbenchSidenav = (props: WorkbenchSidenavProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, contextActions } = props;
  const panel = useRef<HTMLDivElement>(null);
  const drag = usePanelDragSurface(workbench, "sidenav", true);
  const positionActions = usePanelPositionActions(workbench, "sidenav");

  return (
    <ResourceContextMenu actions={[...contextActions, ...positionActions]} closeOnSelect={false} keepMountedWhenEmpty>
      <Box {...drag} h="full" minH="0" minW="0" w="full">
        <WorkbenchFocusRegion
          workbench={workbench}
          region="sidenav"
          data-workbench-region="sidenav"
          as="aside"
          bg={workbenchBackgrounds.sidenav}
          layerStyle="panel"
          display="flex"
          flexDirection="column"
          h="full"
          minH="0"
          minW="0"
          overflow="hidden"
          w="full"
        >
          <Box ref={panel} flex="1" minH="0" minW="0" overflow="hidden">
            <TooltipPanel value={panel}>
              <WorkbenchRegion workbench={workbench} region="sidenav" title={translate("sidenav")} />
            </TooltipPanel>
          </Box>
        </WorkbenchFocusRegion>
      </Box>
    </ResourceContextMenu>
  );
};

interface WorkbenchRegionPanelProps {
  workbench: WorkbenchCore;
  visible?: boolean;
}

export const WORKBENCH_STATUS_BAR_HEIGHT = "2rem";

export const WorkbenchActivityBar = (props: WorkbenchRegionPanelProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench } = props;
  const edge = useWorkbenchArrangement(workbench).activity;
  const horizontal = edge === "top" || edge === "bottom";
  // Laid flat, the whole bar is as short as a header.
  const drag = usePanelDragSurface(workbench, "activity", !horizontal);
  const positionActions = usePanelPositionActions(workbench, "activity");

  return (
    <ResourceContextMenu actions={positionActions}>
      <Box
        {...drag}
        display={props.visible === false ? "none" : "block"}
        flexShrink={0}
        h={horizontal ? "14" : "full"}
        w={horizontal ? "full" : "14"}
      >
        <WorkbenchFocusRegion
          workbench={workbench}
          region="activity"
          data-workbench-region="activity"
          display={props.visible === false ? "none" : "block"}
          as="nav"
          flexShrink={0}
          h="full"
          minH="0"
          overflow="hidden"
          w="full"
        >
          <WorkbenchRegion workbench={workbench} region="activity" title={translate("activityBar")} />
        </WorkbenchFocusRegion>
      </Box>
    </ResourceContextMenu>
  );
};

interface WorkbenchStatusBarProps extends WorkbenchRegionPanelProps {
  leftInset?: "0" | "panel-gap";
  floating?: boolean;
  systemOnly?: boolean;
}

export const WorkbenchStatusBar = (props: WorkbenchStatusBarProps) => {
  const { workbench, leftInset = "panel-gap", floating = false, systemOnly = false } = props;
  const { hasStatusContent } = useStatusBarVisibility(workbench, systemOnly);
  const visible = props.visible !== false && hasStatusContent;
  const chrome = useModeChrome(workbench, "status");
  const systemNoticeAnnouncement = useSystemActivityStatusItem(workbench, props.visible !== false);
  const styles = useSlotRecipe({ key: "statusBar" })();

  return (
    <WorkbenchFocusRegion
      workbench={workbench}
      region="status"
      data-workbench-region="status"
      display={visible ? "block" : "none"}
      as="footer"
      bg={floating ? undefined : "bg"}
      position={floating ? "absolute" : "relative"}
      bottom={floating ? "0" : undefined}
      insetInline={floating ? "0" : undefined}
      zIndex={floating ? "docked" : undefined}
      pointerEvents={floating ? "none" : undefined}
      flexShrink={0}
      h={WORKBENCH_STATUS_BAR_HEIGHT}
      minH="0"
      minW="0"
      overflow="hidden"
    >
      <VisuallyHidden role="status">{systemNoticeAnnouncement}</VisuallyHidden>
      <Box css={styles.root} ml={leftInset}>
        <WorkbenchStatusBarItems workbench={workbench} chrome={systemOnly ? false : chrome} visible={visible} />
      </Box>
    </WorkbenchFocusRegion>
  );
};
