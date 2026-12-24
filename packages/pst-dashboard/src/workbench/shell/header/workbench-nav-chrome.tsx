import { Box, HStack, IconButton } from "@chakra-ui/react";
import { ResourceContextMenu, Tooltip } from "@pstdio/ui";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { workbenchTopHeaderLeadingMenuPath, workbenchTopHeaderTrailingMenuPath } from "../../model";
import { isSingleViewPage } from "../../model/registries/pages/page-main";
import { WorkbenchBreadcrumbView } from "../breadcrumb/breadcrumb-view";
import { useFloatingMenu } from "../panel-menu/floating-menu-context";
import { useModeChrome } from "../region/mode-chrome";
import { PanelDragHeader, usePanelPositionActions } from "../region/panel-position-controls";
import { WorkbenchRegion } from "../region/region";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { workbenchBackgrounds } from "../theme/workbench-theme-background";
import { FullscreenControls } from "../workbench/fullscreen-controls";
import { WorkbenchChrome } from "../workbench/use-initial-resource";
import { WorkbenchPanelToggles } from "../workbench/workbench-panel-toggles";
import { WorkbenchContentHeader } from "./content-header";
import { WorkbenchHeaderActions } from "./header-actions";
import { WorkbenchBreadcrumbActions } from "./resource-actions";
import { WorkbenchPresence } from "./workbench-presence";

interface WorkbenchNavChromeProps {
  workbench: WorkbenchCore;
  hasNav: boolean;
  hasMainHeader?: boolean;
  panelControls?: boolean;
  fullscreenControlsInTitleBar?: boolean;
}

export const WorkbenchNavigationControls = (props: { workbench: WorkbenchCore; loading?: boolean }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench } = props;
  const history = useWorkbenchStore(workbench.pageLocations.historyStore, (state) => state);

  if (props.loading) {
    if (!history.canGoBack && !history.canGoForward) return <progress />;
    return (
      <nav>
        <button
          type="button"
          aria-label={translate("navigateBack")}
          disabled={!history.canGoBack}
          onClick={() => workbench.pageLocations.goBack()}
        >
          ←
        </button>
        <button
          type="button"
          aria-label={translate("navigateForward")}
          disabled={!history.canGoForward}
          onClick={() => workbench.pageLocations.goForward()}
        >
          →
        </button>
      </nav>
    );
  }
  return (
    <HStack gap="2xs" flexShrink={0}>
      <Tooltip content={translate("navigateBack")}>
        <IconButton
          size="xs"
          variant="ghost"
          aria-label={translate("navigateBack")}
          disabled={!history.canGoBack}
          onClick={() => workbench.pageLocations.goBack()}
        >
          <WorkbenchIcon name="ArrowLeft" size={14} />
        </IconButton>
      </Tooltip>
      <Tooltip content={translate("navigateForward")}>
        <IconButton
          size="xs"
          variant="ghost"
          aria-label={translate("navigateForward")}
          disabled={!history.canGoForward}
          onClick={() => workbench.pageLocations.goForward()}
        >
          <WorkbenchIcon name="ArrowRight" size={14} />
        </IconButton>
      </Tooltip>
    </HStack>
  );
};

const MainHeaderIdentity = (props: { workbench: WorkbenchCore; hasNav: boolean; hasMainHeader: boolean }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, hasNav, hasMainHeader } = props;
  return (
    <>
      {!hasNav ? (
        <Box h="full" minW="0" maxW="60%" overflow="hidden">
          <WorkbenchBreadcrumbView workbench={workbench} />
        </Box>
      ) : null}
      <HStack data-workbench-breadcrumb-action-slot="" flexShrink={0} gap="2xs" h="6" justifyContent="center" minW="6">
        <WorkbenchBreadcrumbActions workbench={workbench} />
      </HStack>
      <Box flex={hasMainHeader ? "1" : "0"} h="full" minW="0" overflow="hidden">
        <WorkbenchRegion workbench={workbench} region="main-header" title={translate("mainHeader")} />
      </Box>
      <WorkbenchChrome>
        <WorkbenchHeaderActions workbench={workbench} menuPath={workbenchTopHeaderTrailingMenuPath} />
      </WorkbenchChrome>
    </>
  );
};

const MainPageControls = (props: { workbench: WorkbenchCore; tabbed: boolean; fillsHeader: boolean }) => {
  const { workbench, tabbed, fillsHeader } = props;
  if (tabbed && fillsHeader) return null;
  return (
    <Box flex="1" minW="0" h="full">
      {!tabbed ? <WorkbenchContentHeader workbench={workbench} panel="main" inlinePage /> : null}
    </Box>
  );
};

export const WorkbenchNavChrome = (props: WorkbenchNavChromeProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const {
    workbench,
    hasNav,
    hasMainHeader = false,
    panelControls = true,
    fullscreenControlsInTitleBar = false,
  } = props;
  const tabbed = useWorkbenchStore(
    workbench.pages.store,
    (state) => !isSingleViewPage(state.pages[state.activePageId ?? ""]),
  );
  const menus = useFloatingMenu();
  const border = useWorkbenchStore(workbench.layout.store, () => workbench.layout.getRegionHeaderBorderBottom("nav"));
  const chrome = useModeChrome(workbench, "nav");
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state.active);
  const navFillsHeader = Boolean(chrome && hasNav && !fullscreen);

  const hasParticipants = useWorkbenchStore(workbench.presence.store, (state) => state.participants.length > 0);
  const positionActions = usePanelPositionActions(workbench, "main");

  return (
    <ResourceContextMenu actions={fullscreen ? [] : positionActions} keepMountedWhenEmpty>
      <PanelDragHeader
        workbench={workbench}
        region="main"
        data-workbench-region="nav"
        data-workbench-panel-header="main"
        display={fullscreenControlsInTitleBar && !hasParticipants && !menus.headerPresent ? "none" : "flex"}
        variant="main"
        padding={chrome ? "0" : undefined}
        bg={workbenchBackgrounds.main}
        position="relative"
        flexShrink={0}
        gap="xs"
        overflow="hidden"
        borderBottomWidth={border ? "1px" : "0"}
        borderColor="border.subtle"
        overflowY="hidden"
      >
        <Box display={chrome !== undefined || fullscreen ? "none" : "contents"}>
          <WorkbenchChrome>
            <WorkbenchHeaderActions workbench={workbench} menuPath={workbenchTopHeaderLeadingMenuPath} />
          </WorkbenchChrome>
          <WorkbenchNavigationControls workbench={workbench} />
        </Box>
        <Box
          display={hasNav && !fullscreen ? "block" : "none"}
          flex={chrome ? "1" : undefined}
          h="full"
          minW="0"
          maxW={chrome ? undefined : "60%"}
          overflow="hidden"
        >
          <WorkbenchRegion workbench={workbench} region="nav" title={translate("navChrome")} />
        </Box>
        <Box display={chrome !== undefined || fullscreen ? "none" : "contents"}>
          <WorkbenchChrome>
            <MainHeaderIdentity workbench={workbench} hasNav={hasNav} hasMainHeader={hasMainHeader} />
          </WorkbenchChrome>
        </Box>
        <WorkbenchChrome>
          <MainPageControls workbench={workbench} tabbed={tabbed} fillsHeader={navFillsHeader} />
        </WorkbenchChrome>
        <WorkbenchChrome>
          <WorkbenchPresence workbench={workbench} />
        </WorkbenchChrome>
        {panelControls && !fullscreen ? <WorkbenchPanelToggles workbench={workbench} /> : null}
        {!fullscreenControlsInTitleBar && (panelControls || fullscreen) ? (
          <FullscreenControls workbench={workbench} />
        ) : null}
      </PanelDragHeader>
    </ResourceContextMenu>
  );
};
