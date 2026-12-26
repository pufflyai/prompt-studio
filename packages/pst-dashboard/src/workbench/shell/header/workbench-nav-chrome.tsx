import { Box, Flex, HStack, IconButton } from "@chakra-ui/react";
import { ResourceContextMenu, Tooltip } from "@pstdio/ui";
import { createPortal } from "react-dom";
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
import { WorkbenchPanelToggles } from "../workbench/workbench-panel-toggles";
import { WorkbenchContentHeader } from "./content-header";
import { ControlSlot, useControlSlot } from "./control-slot";
import { WorkbenchHeaderActions } from "./header-actions";
import { PageLocation } from "./page-location";
import { useSingleHeader } from "./use-single-header";
import { WorkbenchPresence } from "./workbench-presence";

interface WorkbenchNavChromeProps {
  workbench: WorkbenchCore;
  hasNav: boolean;
  hasMainHeader?: boolean;
  panelControls?: boolean;
  fullscreenControlsInTitleBar?: boolean;
}

const WorkbenchNavigationControls = (props: { workbench: WorkbenchCore }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench } = props;
  const history = useWorkbenchStore(workbench.pageLocations.historyStore, (state) => state);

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
        <PageLocation workbench={workbench} />
      </HStack>
      <Box flex={hasMainHeader ? "1" : "0"} h="full" minW="0" overflow="hidden">
        <WorkbenchRegion workbench={workbench} region="main-header" title={translate("mainHeader")} />
      </Box>
      <WorkbenchHeaderActions workbench={workbench} menuPath={workbenchTopHeaderTrailingMenuPath} />
    </>
  );
};

const MainPageControls = (props: {
  workbench: WorkbenchCore;
  tabbed: boolean;
  fillsHeader: boolean;
  grow: boolean;
}) => {
  const { workbench, tabbed, fillsHeader, grow } = props;
  if (tabbed && fillsHeader) return null;
  return (
    <Box flex={grow ? "1" : undefined} minW="0" h="full">
      {!tabbed ? <WorkbenchContentHeader workbench={workbench} panel="main" inlinePage /> : null}
    </Box>
  );
};

// The page's own controls take the spare width only when no toolbar follows them.
const besideToolbar = {
  "&:empty": { display: "none" },
  "&:has(+ [data-control-slot]:not(:empty))": { flex: "none" },
};

interface HeaderContentProps {
  workbench: WorkbenchCore;
  hasNav: boolean;
  hasMainHeader: boolean;
  tabbed: boolean;
  fullscreen: boolean;
  singleHeader: boolean;
}

/** The page's location and controls, in the main panel's own header or in the app header. */
const HeaderContent = (props: HeaderContentProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, hasNav, hasMainHeader, tabbed, fullscreen, singleHeader } = props;
  const chrome = useModeChrome(workbench, "nav");
  const ownLocation = chrome === undefined && !fullscreen;
  const showNav = hasNav && !fullscreen;
  return (
    <>
      <Box display={ownLocation ? "contents" : "none"}>
        <WorkbenchHeaderActions workbench={workbench} menuPath={workbenchTopHeaderLeadingMenuPath} />
        <WorkbenchNavigationControls workbench={workbench} />
      </Box>
      <Box
        display={showNav ? "block" : "none"}
        flex={chrome ? "1" : undefined}
        h="full"
        minW="0"
        maxW={chrome ? undefined : "60%"}
        overflow="hidden"
      >
        <WorkbenchRegion workbench={workbench} region="nav" title={translate("navChrome")} />
      </Box>
      <Box display={ownLocation ? "contents" : "none"}>
        <MainHeaderIdentity workbench={workbench} hasNav={hasNav} hasMainHeader={hasMainHeader} />
      </Box>
      {singleHeader ? (
        <Flex flex="1" align="center" h="full" minW="0" overflowX="auto" scrollbarWidth="none">
          <ControlSlot name="page-controls" flex="1 0 auto" css={besideToolbar} />
          <ControlSlot name="page-toolbar" flex="1 0 auto" />
        </Flex>
      ) : null}
      <MainPageControls
        workbench={workbench}
        tabbed={tabbed}
        fillsHeader={Boolean(chrome && showNav)}
        grow={!singleHeader}
      />
      <WorkbenchPresence workbench={workbench} />
    </>
  );
};

export const WorkbenchNavChrome = (props: WorkbenchNavChromeProps) => {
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

  const hasParticipants = useWorkbenchStore(workbench.presence.store, (state) => state.participants.length > 0);
  const positionActions = usePanelPositionActions(workbench, "main");

  const singleHeader = useSingleHeader(workbench);
  const appHeader = useControlSlot("app-header");

  const content = <HeaderContent {...{ workbench, hasNav, hasMainHeader, tabbed, fullscreen, singleHeader }} />;

  if (singleHeader && appHeader)
    return createPortal(
      <Flex data-workbench-region="nav" align="center" gap="xs" h="full" w="full" minW="0">
        {content}
      </Flex>,
      appHeader,
    );

  return (
    <ResourceContextMenu actions={fullscreen ? [] : positionActions} keepMountedWhenEmpty>
      <PanelDragHeader
        workbench={workbench}
        region="main"
        data-workbench-region="nav"
        data-workbench-panel-header="main"
        display={
          fullscreenControlsInTitleBar && !singleHeader && !hasParticipants && !menus.headerPresent ? "none" : "flex"
        }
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
        {content}
        {panelControls && !fullscreen ? <WorkbenchPanelToggles workbench={workbench} /> : null}
        {!fullscreenControlsInTitleBar && (panelControls || fullscreen) ? (
          <FullscreenControls workbench={workbench} />
        ) : null}
      </PanelDragHeader>
    </ResourceContextMenu>
  );
};
