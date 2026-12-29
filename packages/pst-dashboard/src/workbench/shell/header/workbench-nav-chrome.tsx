import { Box, Flex, HStack, IconButton } from "@chakra-ui/react";
import { Header, ResourceContextMenu, Tooltip } from "@pstdio/ui";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import { workbenchTopHeaderLeadingMenuPath, workbenchTopHeaderTrailingMenuPath } from "../../model";
import { isSingleViewPage } from "../../model/registries/pages/page-main";
import { WorkbenchBreadcrumbView } from "../breadcrumb/breadcrumb-view";
import { useFloatingMenu } from "../panel-menu/floating-menu-context";
import { PanelDragHeader, usePanelPositionActions } from "../region/panel-position-controls";
import { WorkbenchRegion } from "../region/region";
import { useModeChrome } from "../region/use-mode-chrome";
import { WorkbenchIcon } from "../shared/icon";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { workbenchBackgrounds } from "../theme/workbench-theme-background";
import { FullscreenControls } from "../workbench/fullscreen-controls";
import { WorkbenchChrome } from "../workbench/use-initial-resource";
import { WorkbenchPanelToggles } from "../workbench/workbench-panel-toggles";
import { WorkbenchContentHeader } from "./content-header";
import { ControlSlot, useControlSlot } from "./control-slot";
import { WorkbenchHeaderActions } from "./header-actions";
import { PageLocation } from "./page-location";
import { useShowsPageLocation } from "./use-page-location";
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

export const CatalogNavigation = ({ workbench }: { workbench: WorkbenchCore }) => {
  const { t: translate } = useWorkbenchTranslation();
  return (
    <HStack align="center" gap="sm" p="sm">
      <WorkbenchNavigationControls workbench={workbench} />
      <span role="status">{translate("loading")}</span>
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
      <WorkbenchChrome>
        <WorkbenchHeaderActions workbench={workbench} menuPath={workbenchTopHeaderTrailingMenuPath} />
      </WorkbenchChrome>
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

interface HeaderLocationProps {
  workbench: WorkbenchCore;
  hasNav: boolean;
  hasMainHeader: boolean;
  fullscreen: boolean;
  history?: HTMLElement;
}

/** Where the page is, in the main panel's own header or in the app header. */
const HeaderLocation = (props: HeaderLocationProps) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, hasNav, hasMainHeader, fullscreen, history } = props;
  const chrome = useModeChrome(workbench, "nav");
  const ownLocation = useShowsPageLocation(workbench);
  const showNav = hasNav && !fullscreen;
  const leading = (
    <Box display={ownLocation ? "contents" : "none"}>
      <WorkbenchChrome>
        <WorkbenchHeaderActions workbench={workbench} menuPath={workbenchTopHeaderLeadingMenuPath} />
      </WorkbenchChrome>
      <WorkbenchNavigationControls workbench={workbench} />
    </Box>
  );
  return (
    <>
      {history ? createPortal(leading, history) : leading}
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
        <WorkbenchChrome>
          <MainHeaderIdentity workbench={workbench} hasNav={hasNav} hasMainHeader={hasMainHeader} />
        </WorkbenchChrome>
      </Box>
    </>
  );
};

const MainHostControls = (props: {
  workbench: WorkbenchCore;
  fullscreen: boolean;
  panelControls: boolean;
  fullscreenControlsInTitleBar: boolean;
}) => {
  const { workbench, fullscreen, panelControls, fullscreenControlsInTitleBar } = props;
  return (
    <>
      {panelControls && !fullscreen ? <WorkbenchPanelToggles workbench={workbench} /> : null}
      {!fullscreenControlsInTitleBar && (panelControls || fullscreen) ? (
        <FullscreenControls workbench={workbench} />
      ) : null}
    </>
  );
};

/** Main's location inside the host's app header. It still drags Main and opens its move menu. */
const AppHeaderLocation = (props: {
  workbench: WorkbenchCore;
  location: ReactNode;
  fullscreen: boolean;
  children: ReactNode;
}) => {
  const { workbench, location, fullscreen, children } = props;
  const positionActions = usePanelPositionActions(workbench, "main");
  return (
    <ResourceContextMenu actions={fullscreen ? [] : positionActions} keepMountedWhenEmpty>
      <PanelDragHeader
        workbench={workbench}
        region="main"
        as="div"
        role="group"
        data-workbench-region="nav"
        data-workbench-panel-header="main"
        padding="0"
        gap="xs"
        h="full"
        w="full"
        minW="0"
        overflow="hidden"
      >
        {location}
        <Flex flex="1" justify="flex-end" align="center" gap="xs" h="full" minW="0">
          {children}
          <WorkbenchChrome>
            <WorkbenchPresence workbench={workbench} />
          </WorkbenchChrome>
        </Flex>
      </PanelDragHeader>
    </ResourceContextMenu>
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
  const history = useControlSlot("app-header-history");
  // A mode's own navigation replaces the location, so it stays with Main unless the mode asks for one header.
  const host = singleHeader || !chrome ? appHeader : undefined;

  const location = (
    <HeaderLocation {...{ workbench, hasNav, hasMainHeader, fullscreen }} history={host ? history : undefined} />
  );
  const pageControls = (
    <WorkbenchChrome>
      <MainPageControls
        workbench={workbench}
        tabbed={tabbed}
        fillsHeader={Boolean(chrome && hasNav && !fullscreen)}
        grow={!singleHeader}
      />
    </WorkbenchChrome>
  );
  const hostControls = <MainHostControls {...{ workbench, fullscreen, panelControls, fullscreenControlsInTitleBar }} />;
  const row = {
    variant: "main",
    bg: workbenchBackgrounds.main,
    position: "relative",
    flexShrink: 0,
    gap: "xs",
    overflow: "hidden",
    borderBottomWidth: border ? "1px" : "0",
    borderColor: "border.subtle",
  } as const;

  if (host)
    return (
      <>
        {createPortal(
          <AppHeaderLocation workbench={workbench} location={location} fullscreen={fullscreen}>
            {singleHeader ? (
              <>
                <ControlSlot name="page-controls" />
                {pageControls}
              </>
            ) : null}
          </AppHeaderLocation>,
          host,
        )}
        {singleHeader ? null : (
          <Header
            {...row}
            as="div"
            data-workbench-main-controls=""
            display={
              menus.headerPresent || panelControls || (fullscreen && !fullscreenControlsInTitleBar) ? "flex" : "none"
            }
          >
            {pageControls}
            {hostControls}
          </Header>
        )}
      </>
    );

  return (
    <ResourceContextMenu actions={fullscreen ? [] : positionActions} keepMountedWhenEmpty>
      <PanelDragHeader
        {...row}
        workbench={workbench}
        region="main"
        data-workbench-region="nav"
        data-workbench-panel-header="main"
        display={
          fullscreenControlsInTitleBar && !singleHeader && !hasParticipants && !menus.headerPresent ? "none" : "flex"
        }
        padding={chrome ? "0" : undefined}
      >
        {location}
        {singleHeader ? (
          <Flex flex="1" justify="flex-end" align="center" h="full" minW="0">
            <ControlSlot name="page-controls" />
          </Flex>
        ) : null}
        {pageControls}
        <WorkbenchChrome>
          <WorkbenchPresence workbench={workbench} />
        </WorkbenchChrome>
        {hostControls}
      </PanelDragHeader>
    </ResourceContextMenu>
  );
};
