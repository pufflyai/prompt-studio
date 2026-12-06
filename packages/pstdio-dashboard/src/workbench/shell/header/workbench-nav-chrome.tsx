import { ResourceContextMenu } from "@pstdio/ui";
import { IconButton } from "@pstdio/ui-core/workbench";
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

const WorkbenchNavigationControls = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  const history = useWorkbenchStore(workbench.pageLocations.historyStore, (state) => state);

  return (
    <div className="workbench-header-actions">
      <IconButton
        className="workbench-header-icon"
        focusableWhenDisabled={false}
        data-variant="ghost"
        aria-label="Navigate back"
        disabled={!history.canGoBack}
        onClick={() => workbench.pageLocations.goBack()}
      >
        <WorkbenchIcon name="ArrowLeft" size={14} />
      </IconButton>
      <IconButton
        className="workbench-header-icon"
        focusableWhenDisabled={false}
        data-variant="ghost"
        aria-label="Navigate forward"
        disabled={!history.canGoForward}
        onClick={() => workbench.pageLocations.goForward()}
      >
        <WorkbenchIcon name="ArrowRight" size={14} />
      </IconButton>
    </div>
  );
};

const MainHeaderIdentity = (props: { workbench: WorkbenchCore; hasNav: boolean; hasMainHeader: boolean }) => {
  const { workbench, hasNav, hasMainHeader } = props;
  return (
    <>
      {!hasNav ? (
        <div className="workbench-nav-slot workbench-nav-identity">
          <WorkbenchBreadcrumbView workbench={workbench} />
        </div>
      ) : null}
      <div className="workbench-header-actions" data-workbench-breadcrumb-action-slot="">
        <WorkbenchBreadcrumbActions workbench={workbench} />
      </div>
      <div className="workbench-nav-slot" style={{ flex: hasMainHeader ? 1 : 0 }}>
        <WorkbenchRegion workbench={workbench} region="main-header" title="Main header" />
      </div>
      <WorkbenchHeaderActions workbench={workbench} menuPath={workbenchTopHeaderTrailingMenuPath} />
    </>
  );
};

const MainPageControls = (props: { workbench: WorkbenchCore; tabbed: boolean; fillsHeader: boolean }) => {
  const { workbench, tabbed, fillsHeader } = props;
  if (tabbed && fillsHeader) return null;
  return (
    <div className="workbench-nav-page-controls">
      {!tabbed ? <WorkbenchContentHeader workbench={workbench} panel="main" inlinePage /> : null}
    </div>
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
        <div className="workbench-nav-defaults" hidden={chrome !== undefined || fullscreen}>
          <WorkbenchHeaderActions workbench={workbench} menuPath={workbenchTopHeaderLeadingMenuPath} />
          <WorkbenchNavigationControls workbench={workbench} />
        </div>
        <div
          className={chrome ? "workbench-nav-slot workbench-nav-fill" : "workbench-nav-slot workbench-nav-identity"}
          hidden={!hasNav || fullscreen}
        >
          <WorkbenchRegion workbench={workbench} region="nav" title="Nav Chrome" />
        </div>
        <div className="workbench-nav-defaults" hidden={chrome !== undefined || fullscreen}>
          <MainHeaderIdentity workbench={workbench} hasNav={hasNav} hasMainHeader={hasMainHeader} />
        </div>
        <MainPageControls workbench={workbench} tabbed={tabbed} fillsHeader={navFillsHeader} />
        <WorkbenchPresence workbench={workbench} />
        {panelControls && !fullscreen ? <WorkbenchPanelToggles workbench={workbench} /> : null}
        {!fullscreenControlsInTitleBar && (panelControls || fullscreen) ? (
          <FullscreenControls workbench={workbench} />
        ) : null}
      </PanelDragHeader>
    </ResourceContextMenu>
  );
};
