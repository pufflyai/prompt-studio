import { Flex } from "@chakra-ui/react";
import { HostStorageScope, type ThemePreferenceStorage, UiScopeProvider } from "@pstdio/ui";
import { type ReactNode, useLayoutEffect, useState } from "react";
import type { WorkbenchCore, WorkbenchPanelRegion } from "../../model";
import { installWorkbenchControlsRenderer } from "../../renderers/controls/install-controls-renderer";
import { installWorkbenchDataTableRenderer } from "../../renderers/data-table/install-data-table-renderer";
import { installWorkbenchFileRenderer } from "../../renderers/file/install-file-renderer";
import { installWorkbenchKanbanRenderer } from "../../renderers/kanban/install-kanban-renderer";
import { installWorkbenchTreeRenderer } from "../../renderers/tree/install-tree-renderer";
import { WorkbenchCommandPalette } from "../command-palette/command-palette";
import type { CommandParamFieldRenderer } from "../command-palette/command-params-dialog";
import { WorkbenchKeyboardLayer } from "../keybindings/keyboard-layer";
import { WorkbenchKeybindingDispatcher } from "../keybindings/workbench-keybinding-dispatcher";
import { WorkbenchPanelMenuHosts } from "../panel-menu/panel-menu-hosts";
import { movePanelHost } from "../region/move-panel-host";
import { WorkbenchPanelViewHosts } from "../region/panel-view-hosts";
import { useWorkbenchPanelHeaderVisible } from "../region/region-tabs";
import { WorkbenchTabDragProvider } from "../region/tab-drag-context";
import { usePanelPolicy } from "../shared/use-panel-policy";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { ViewActivityContext } from "../shared/view-activity-context";
import { WorkbenchAttachedSidePanel, WorkbenchFloatingSidePanel } from "../side-panel/side-panel";
import { useWorkbenchFileIconThemePreferences } from "../theme/use-workbench-file-icon-theme-preferences";
import { useWorkbenchThemePreferences } from "../theme/use-workbench-theme-preferences";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { WorkbenchThemeScope } from "../theme/workbench-theme-scope";
import { FullscreenKeyboard } from "./fullscreen-controls";
import { WorkbenchOverlayLayer } from "./overlay-layer";
import { ProjectDocks } from "./project-docks";
import { useSidenavContextActions } from "./use-sidenav-context-actions";
import { useWorkbenchLayoutFlags } from "./use-workbench-layout-flags";
import { WorkbenchKeyboardFrame } from "./workbench-keyboard-frame";
import { WORKBENCH_STATUS_BAR_HEIGHT, WorkbenchSidenav, WorkbenchStatusBar } from "./workbench-panels";
import { WorkbenchSidePanelRegionHeader, WorkbenchSidePanelRegionPortal } from "./workbench-side-panel-layout";
import { WorkbenchSingleTab } from "./workbench-single-tab";

interface WorkbenchProps {
  /** The host renders WorkbenchPanelToggles and WorkbenchFullscreenToggle outside the navigation header. */
  panelControlsPlacement?: "nav" | "host";
  workbench: WorkbenchCore;
  /** Host chrome above all workbench regions, inside the current theme. */
  titleBar?: ReactNode;
  /** Keep host chrome visible in Main fullscreen. With host panel controls, it must provide the exit button. */
  keepTitleBarInFullscreen?: boolean;
  renderParamField?: CommandParamFieldRenderer;
  /** Icon shown in the closed Side Panel's bubble launcher. */
  sidePanelBubbleIcon?: ReactNode;
  /** Host action for opening the closed Side Panel from its bubble launcher. */
  onOpenSidePanel?: () => void | Promise<void>;
  /** Host storage for the chosen theme. Defaults to browser storage. */
  themeStorage?: ThemePreferenceStorage;
  singleTab?: { region: WorkbenchPanelRegion; widgetId?: string; fallback?: ReactNode };
}

const createSidePanelHost = () => {
  if (typeof document === "undefined") return null;
  const host = document.createElement("div");
  host.style.display = "contents";
  host.dataset.workbenchSidePanelHost = "";
  return host;
};

const installPanelRenderers = (
  workbench: WorkbenchCore,
  renderParamField: CommandParamFieldRenderer | undefined,
  onSidenavContextActionsChange?: ReturnType<typeof useSidenavContextActions>["onSidenavContextActionsChange"],
) => {
  installWorkbenchTreeRenderer(workbench, { renderParamField, onSidenavContextActionsChange });
  installWorkbenchKanbanRenderer(workbench, { renderParamField });
  installWorkbenchDataTableRenderer(workbench, { renderParamField });
  installWorkbenchFileRenderer(workbench);
  installWorkbenchControlsRenderer(workbench, { renderParamField });
};

const WorkbenchContent = (props: WorkbenchProps) => {
  const {
    workbench,
    renderParamField,
    sidePanelBubbleIcon,
    onOpenSidePanel,
    titleBar,
    panelControlsPlacement,
    keepTitleBarInFullscreen = false,
  } = props;
  const { contextActions: sidenavContextActions, onSidenavContextActionsChange } = useSidenavContextActions(workbench);
  installPanelRenderers(workbench, renderParamField, onSidenavContextActionsChange);
  const [attachedSidePanelSlot, setAttachedSidePanelSlot] = useState<HTMLDivElement | null>(null);
  const [floatingSidePanelSlot, setFloatingSidePanelSlot] = useState<HTMLDivElement | null>(null);
  const [sidePanelHost] = useState(createSidePanelHost);

  const paletteOpen = useWorkbenchStore(workbench.commandPalette.store, (state) => state.open);
  const paletteInitialQuery = useWorkbenchStore(workbench.commandPalette.store, (state) => state.initialQuery);
  const sidenavOpen = useWorkbenchStore(workbench.layout.store, (state) => state.layout.regions.sidenav.visible);
  const hasSidePanelHeader = useWorkbenchPanelHeaderVisible(workbench, "side");
  const sidePanelMode = useWorkbenchStore(workbench.layout.store, () => workbench.sidePanel.getMode());
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state);
  const fullscreenTitleBar = fullscreen.active && keepTitleBarInFullscreen;
  let presentedSideMode = sidePanelMode;
  if (fullscreen.active) presentedSideMode = fullscreen.sideOpen ? "floating" : "closed";

  const { hasActivityBarWidgets, hasNavWidgets, hasSideHeaderWidgets, hasSidenavWidgets, hasDockedStatusBar } =
    useWorkbenchLayoutFlags(workbench);
  const showActivity = !fullscreen.active && hasActivityBarWidgets;
  const panelLeftInset = showActivity ? "0" : "panel-gap";
  const showStatus = !fullscreen.active && hasDockedStatusBar;
  const sidePolicy = usePanelPolicy(workbench, "side");
  const hasSidePanel = sidePolicy.provided;
  const showSidenav = hasSidenavWidgets;
  const showAttachedSidePanel = hasSidePanel && presentedSideMode === "attached";
  // Closed removes the Side Panel's footprint, not its live region. Keeping the
  // portal in the hidden attached slot preserves provider and renderer state.

  const sideHeader =
    hasSideHeaderWidgets || hasSidePanelHeader ? (
      <WorkbenchSidePanelRegionHeader workbench={workbench} hasSideHeader={hasSideHeaderWidgets} />
    ) : undefined;
  // The host's current parent is read in the effect, not during render: React Compiler skips
  // components that read refs or the DOM while rendering. A closed Side Panel leaves the host where it is.
  useLayoutEffect(() => {
    if (!sidePanelHost) return;
    let slot: HTMLElement | null = attachedSidePanelSlot;
    if (presentedSideMode === "floating") slot = floatingSidePanelSlot;
    else if (presentedSideMode === "closed") slot = sidePanelHost.parentElement ?? attachedSidePanelSlot;
    movePanelHost(sidePanelHost, slot);
  }, [sidePanelHost, presentedSideMode, attachedSidePanelSlot, floatingSidePanelSlot]);

  const contentFrame = (
    <Flex position="relative" h="full" minH="0" minW="0" w="full">
      <WorkbenchKeyboardFrame>
        <ProjectDocks
          workbench={workbench}
          hasActivity={hasActivityBarWidgets}
          showNavigation={showSidenav}
          navigationOpen={sidenavOpen}
          navigation={<WorkbenchSidenav workbench={workbench} contextActions={sidenavContextActions} />}
          sideProvided={hasSidePanel}
          sideAttached={showAttachedSidePanel}
          sideFloating={presentedSideMode === "floating"}
          side={
            <WorkbenchAttachedSidePanel
              workbench={workbench}
              header={sideHeader}
              contentSlotRef={setAttachedSidePanelSlot}
            />
          }
          fullscreen={fullscreen.active}
          hasNav={hasNavWidgets}
          panelControls={panelControlsPlacement !== "host"}
          fullscreenControlsInTitleBar={fullscreenTitleBar && panelControlsPlacement === "host"}
        />
      </WorkbenchKeyboardFrame>
      <WorkbenchOverlayLayer workbench={workbench} />
    </Flex>
  );

  return (
    <>
      <Flex direction="column" h="full" minH="0" minW="0" position="relative" w="full">
        <Flex display={fullscreen.active && !fullscreenTitleBar ? "none" : "contents"}>{titleBar}</Flex>
        <Flex
          flex="1"
          minH="0"
          minW="0"
          overflow="hidden"
          pt="panel-gap"
          // The status bar owns the space under the panels, so its items center in it.
          pb={showStatus ? "0" : "panel-gap"}
          pr="panel-gap"
          pl={panelLeftInset}
        >
          {contentFrame}
        </Flex>
        <WorkbenchStatusBar
          workbench={workbench}
          visible={!fullscreen.active}
          floating={!showStatus}
          leftInset={panelLeftInset}
        />
        <WorkbenchFloatingSidePanel
          workbench={workbench}
          available={hasSidePanel}
          bubbleIcon={sidePanelBubbleIcon}
          onOpen={onOpenSidePanel}
          contentSlotRef={setFloatingSidePanelSlot}
          bottomOffset={showStatus ? WORKBENCH_STATUS_BAR_HEIGHT : undefined}
          header={sideHeader}
        />
        <WorkbenchCommandPalette
          workbench={workbench}
          open={paletteOpen}
          initialQuery={paletteInitialQuery}
          renderParamField={renderParamField}
          onClose={() => workbench.commandPalette.close()}
        />
        <WorkbenchKeybindingDispatcher workbench={workbench} />
        <WorkbenchKeyboardLayer workbench={workbench} />
        <FullscreenKeyboard workbench={workbench} />
      </Flex>
      <WorkbenchSidePanelRegionPortal workbench={workbench} sidePanelHost={sidePanelHost} />
    </>
  );
};

export const Workbench = (props: WorkbenchProps) => {
  if (props.singleTab) installPanelRenderers(props.workbench, props.renderParamField);
  const active = useWorkbenchStore(props.workbench.activation.store, (state) => state.active);
  const themePreferences = useWorkbenchThemePreferences(props.workbench);
  const mode = useWorkbenchStore(props.workbench.modes.store, (state) =>
    state.activeModeId ? state.modes[state.activeModeId] : undefined,
  );
  const fileIconThemePreferences = useWorkbenchFileIconThemePreferences(props.workbench);

  return (
    <ViewActivityContext value={active}>
      <UiScopeProvider active={active}>
        <HostStorageScope scope={props.workbench.host.storageScope}>
          <WorkbenchThemeProvider
            themePreferences={themePreferences}
            fileIconThemePreferences={fileIconThemePreferences}
            defaultThemePreference={mode?.defaultTheme}
            preferenceScope={mode?.defaultTheme ? mode.id : undefined}
            themeStorage={props.themeStorage}
          >
            <WorkbenchThemeScope>
              {props.singleTab ? (
                <WorkbenchSingleTab workbench={props.workbench} titleBar={props.titleBar} {...props.singleTab} />
              ) : (
                <WorkbenchTabDragProvider workbench={props.workbench}>
                  <WorkbenchPanelViewHosts workbench={props.workbench}>
                    <WorkbenchPanelMenuHosts workbench={props.workbench}>
                      <WorkbenchContent {...props} />
                    </WorkbenchPanelMenuHosts>
                  </WorkbenchPanelViewHosts>
                </WorkbenchTabDragProvider>
              )}
            </WorkbenchThemeScope>
          </WorkbenchThemeProvider>
        </HostStorageScope>
      </UiScopeProvider>
    </ViewActivityContext>
  );
};
