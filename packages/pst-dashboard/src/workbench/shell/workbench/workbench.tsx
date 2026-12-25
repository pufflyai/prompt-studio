import { Flex } from "@chakra-ui/react";
import {
  HostStorageScope,
  ResizableSplitLayout,
  type ThemePreferenceStorage,
  UiScopeProvider,
  UiScopeRoot,
} from "@pstdio/ui";
import { type ReactNode, type RefObject, useContext, useLayoutEffect, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore, WorkbenchPanelRegion } from "../../model";
import { installWorkbenchControlsRenderer } from "../../renderers/controls/install-controls-renderer";
import { installWorkbenchDataTableRenderer } from "../../renderers/data-table/install-data-table-renderer";
import { installWorkbenchFileRenderer } from "../../renderers/file/install-file-renderer";
import { installWorkbenchKanbanRenderer } from "../../renderers/kanban/install-kanban-renderer";
import { installWorkbenchTreeRenderer } from "../../renderers/tree/install-tree-renderer";
import { WorkbenchCommandPaletteHost } from "../command-palette/command-palette-host";
import type { CommandParamFieldRenderer } from "../command-palette/command-params-dialog";
import { CatalogNavigation } from "../header/workbench-nav-chrome";
import { WorkbenchKeyboardLayer } from "../keybindings/keyboard-layer";
import { WorkbenchKeybindingDispatcher } from "../keybindings/workbench-keybinding-dispatcher";
import { WorkbenchPanelMenuHosts } from "../panel-menu/panel-menu-hosts";
import { movePanelHost } from "../region/move-panel-host";
import { WorkbenchPanelDropFrame } from "../region/panel-drop-frame";
import { WorkbenchPanelViewHosts } from "../region/panel-view-hosts";
import { useWorkbenchPanelHeaderVisible } from "../region/region-tabs";
import { WorkbenchTabDragProvider } from "../region/tab-drag-context";
import { usePanelPolicy } from "../shared/use-panel-policy";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { usePanelResizePreview, ViewActivityContext, ViewPreviewContext } from "../shared/view-activity-context";
import { previewRetainedSidePanel } from "../side-panel/preview-retained-side-panel";
import { WorkbenchFloatingSidePanel } from "../side-panel/side-panel";
import { useWorkbenchFileIconThemePreferences } from "../theme/use-workbench-file-icon-theme-preferences";
import { useWorkbenchThemePreferences } from "../theme/use-workbench-theme-preferences";
import { workbenchBackgrounds } from "../theme/workbench-theme-background";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { WorkbenchThemeScope } from "../theme/workbench-theme-scope";
import { FullscreenKeyboard } from "./fullscreen-controls";
import { WorkbenchOverlayLayer } from "./overlay-layer";
import { CONTENT_MIN_SIZE_PX } from "./panel-default-sizes";
import { InitialResourcePending, useInitialResource, WorkbenchChrome } from "./use-initial-resource";
import { useSidenavContextActions } from "./use-sidenav-context-actions";
import { useWorkbenchArrangement } from "./use-workbench-arrangement";
import { useWorkbenchLayoutFlags } from "./use-workbench-layout-flags";
import { WorkbenchArrangementFrame } from "./workbench-arrangement";
import { WorkbenchBody } from "./workbench-body";
import { resolvePanelCollapsible } from "./workbench-panel-state";
import { WORKBENCH_STATUS_BAR_HEIGHT, WorkbenchSidenav, WorkbenchStatusBar } from "./workbench-panels";
import { WorkbenchSidePanelBoundary } from "./workbench-side-panel-boundary";
import { WorkbenchSidePanelRegionHeader, WorkbenchSidePanelRegionPortal } from "./workbench-side-panel-layout";
import { WorkbenchSingleTab } from "./workbench-single-tab";

interface WorkbenchProps {
  catalogPending?: boolean;
  prioritizeResource?: boolean;
  /** The host renders WorkbenchPanelToggles and WorkbenchFullscreenToggle outside the navigation header. */
  panelControlsPlacement?: "nav" | "host";
  workbench: WorkbenchCore;
  /** Host chrome above all workbench regions, inside the current theme. */
  titleBar?: ReactNode;
  /** Keep host chrome visible in Main fullscreen. With host panel controls, it must provide the exit button. */
  keepTitleBarInFullscreen?: boolean;
  renderParamField?: CommandParamFieldRenderer;
  /** Host storage for the chosen theme. Defaults to browser storage. */
  themeStorage?: ThemePreferenceStorage;
  singleTab?: { region: WorkbenchPanelRegion; widgetId?: string; fallback?: ReactNode };
}

const SIDENAV_DEFAULT_SIZE_PX = 250;
const SIDENAV_MIN_SIZE_PX = 200;

const resolveSidenavSize = (workbench: WorkbenchCore, persistedSize: number | undefined) => {
  const regionSize = workbench.layout.getRegionSize("sidenav");

  return {
    defaultPx: persistedSize ?? regionSize?.defaultPx ?? SIDENAV_DEFAULT_SIZE_PX,
    minPx: regionSize?.minPx ?? SIDENAV_MIN_SIZE_PX,
    maxPx: regionSize?.maxPx,
  };
};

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

const presentSidePanelMode = (mode: "attached" | "closed" | "floating", fullscreen: boolean, sideOpen: boolean) => {
  if (!fullscreen) return mode;
  return sideOpen ? "floating" : "closed";
};

const resolveSidePanelSlot = (
  mode: "attached" | "closed" | "floating",
  host: HTMLDivElement,
  attached: HTMLDivElement | null,
  floating: HTMLDivElement | null,
) => {
  if (mode === "floating") return floating;
  return mode === "closed" ? (host.parentElement ?? attached) : attached;
};

const WorkbenchContent = (props: WorkbenchProps & { frameRef: RefObject<HTMLDivElement | null> }) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, renderParamField, titleBar, panelControlsPlacement, keepTitleBarInFullscreen = false } = props;
  const arrangement = useWorkbenchArrangement(workbench);
  const active = useContext(ViewActivityContext);
  const { contextActions: sidenavContextActions, onSidenavContextActionsChange } = useSidenavContextActions(workbench);
  installPanelRenderers(workbench, renderParamField, onSidenavContextActionsChange);
  const [attachedSidePanelSlot, setAttachedSidePanelSlot] = useState<HTMLDivElement | null>(null);
  const [floatingSidePanelSlot, setFloatingSidePanelSlot] = useState<HTMLDivElement | null>(null);
  const [sidePanelHost] = useState(createSidePanelHost);
  const sidenavPreview = usePanelResizePreview(active);
  const sidePreview = usePanelResizePreview(active);

  const sidenavOpen = useWorkbenchStore(workbench.layout.store, (state) => state.layout.regions.sidenav.visible);
  const hasSidePanelHeader = useWorkbenchPanelHeaderVisible(workbench, "side");
  const sidePanelMode = useWorkbenchStore(workbench.layout.store, () => workbench.sidePanel.getMode());
  const fullscreen = useWorkbenchStore(workbench.fullscreen.store, (state) => state);
  const fullscreenTitleBar = fullscreen.active && keepTitleBarInFullscreen;
  const titleBarVisible = Boolean(titleBar) && (!fullscreen.active || fullscreenTitleBar);
  const presentedSideMode = presentSidePanelMode(sidePanelMode, fullscreen.active, fullscreen.sideOpen);

  const { hasActivityBarWidgets, hasNavWidgets, hasSideHeaderWidgets, hasSidenavWidgets, hasDockedStatusBar } =
    useWorkbenchLayoutFlags(workbench);
  const showActivity = !fullscreen.active && hasActivityBarWidgets;
  const panelLeftInset = showActivity ? "0" : "panel-gap";
  const showStatus = !fullscreen.active && hasDockedStatusBar;
  const sidePolicy = usePanelPolicy(workbench, "side");
  const sidenavPolicy = usePanelPolicy(workbench, "sidenav");
  const hasSidePanel = sidePolicy.provided;
  const showSidenav = hasSidenavWidgets;
  const sidenavVisible = !fullscreen.active && showSidenav && sidenavOpen;
  const sidenavCollapsible = resolvePanelCollapsible(workbench, "sidenav");
  const persistedSidenavSize = useWorkbenchStore(workbench.layout.store, (state) => state.layout.regions.sidenav.size);
  const sidenavSize = resolveSidenavSize(workbench, persistedSidenavSize);
  const showAttachedSidePanel = hasSidePanel && presentedSideMode === "attached";
  const sidePanelVisible = hasSidePanel && presentedSideMode !== "closed";
  // Closed removes the Side Panel's footprint, not its live region. Keeping the
  // portal in the hidden attached slot preserves provider and renderer state.
  const setPanelOpen = workbench.shell.setRegionOpen;

  const sideHeader =
    hasSideHeaderWidgets || hasSidePanelHeader ? (
      <WorkbenchSidePanelRegionHeader workbench={workbench} hasSideHeader={hasSideHeaderWidgets} />
    ) : undefined;
  // Ordinary hiding keeps connected webviews in their last slot. Only an explicit move reparents them.
  useLayoutEffect(() => {
    if (!sidePanelHost) return;
    movePanelHost(
      sidePanelHost,
      resolveSidePanelSlot(presentedSideMode, sidePanelHost, attachedSidePanelSlot, floatingSidePanelSlot),
    );
  }, [sidePanelHost, presentedSideMode, attachedSidePanelSlot, floatingSidePanelSlot]);

  const contentWithMainPanel = (
    <WorkbenchBody
      workbench={workbench}
      hasNav={hasNavWidgets}
      panelControls={panelControlsPlacement !== "host"}
      fullscreenControlsInTitleBar={fullscreenTitleBar && panelControlsPlacement === "host"}
    />
  );

  const contentWithSidenav = (
    <WorkbenchPanelDropFrame workbench={workbench} region="sidenav">
      <ResizableSplitLayout
        flex="1"
        minH="0"
        minW="0"
        resizablePanel={
          <ViewActivityContext value={active && sidenavVisible}>
            <ViewPreviewContext value={sidenavPreview.previewing}>
              <WorkbenchSidenav workbench={workbench} contextActions={sidenavContextActions} />
            </ViewPreviewContext>
          </ViewActivityContext>
        }
        resizableSide={arrangement.sidenav}
        previewingPlacement={arrangement.previewingPlacement}
        contentPanel={
          <WorkbenchSidePanelBoundary
            workbench={workbench}
            showAttachedSidePanel={showAttachedSidePanel}
            contentFrame={contentWithMainPanel}
            sideHeader={sideHeader}
            contentMinSizePx={CONTENT_MIN_SIZE_PX}
            onAttachedSlotChange={setAttachedSidePanelSlot}
            onReopenPreview={() =>
              sidePreview.beginPreview(() => {
                return previewRetainedSidePanel(sidePanelHost, attachedSidePanelSlot);
              })
            }
          />
        }
        collapsed={!sidenavVisible}
        resizable={sidenavPolicy.resizable}
        collapsible={sidenavPolicy.canClose && sidenavCollapsible}
        reopenOnDrag={!fullscreen.active && showSidenav && sidenavPolicy.canOpen}
        defaultSizePx={sidenavSize.defaultPx}
        minSizePx={sidenavSize.minPx}
        maxSizePx={sidenavSize.maxPx}
        contentMinSizePx={CONTENT_MIN_SIZE_PX}
        resizeLabel={translate("resizeSidenav")}
        onReopenPreview={() => sidenavPreview.beginPreview()}
        onSizeChange={(width) => workbench.shell.setRegionSize("sidenav", width)}
        onCollapsedChange={(collapsed) => {
          if (!collapsed || sidenavCollapsible) setPanelOpen("sidenav", !collapsed);
        }}
      />
    </WorkbenchPanelDropFrame>
  );

  const contentFrame = (
    <Flex position="relative" h="full" minH="0" minW="0" w="full" bg={workbenchBackgrounds.main} color="fg">
      <WorkbenchArrangementFrame workbench={workbench} activityVisible={showActivity}>
        {contentWithSidenav}
      </WorkbenchArrangementFrame>
      <WorkbenchOverlayLayer workbench={workbench} />
    </Flex>
  );

  return (
    <>
      <Flex ref={props.frameRef} direction="column" h="full" minH="0" minW="0" position="relative" w="full">
        <Flex display={titleBarVisible ? "contents" : "none"}>{titleBar}</Flex>
        <Flex
          flex="1"
          minH="0"
          minW="0"
          overflow="hidden"
          // Panels sit directly under the title bar; without one they keep the outer gap.
          pt={titleBarVisible ? "0" : "panel-gap"}
          // The status bar owns the space under the panels, so its items center in it.
          pb={showStatus ? "0" : "panel-gap"}
          pr="panel-gap"
          pl={panelLeftInset}
        >
          {contentFrame}
        </Flex>
        <WorkbenchChrome>
          <WorkbenchStatusBar
            workbench={workbench}
            systemOnly={fullscreen.active}
            floating={!showStatus}
            leftInset={panelLeftInset}
          />
        </WorkbenchChrome>
        <WorkbenchChrome>
          <WorkbenchFloatingSidePanel
            workbench={workbench}
            available={hasSidePanel}
            contentSlotRef={setFloatingSidePanelSlot}
            bottomOffset={showStatus ? WORKBENCH_STATUS_BAR_HEIGHT : undefined}
            header={sideHeader}
          />
        </WorkbenchChrome>
        <FullscreenKeyboard workbench={workbench} />
      </Flex>
      <ViewActivityContext value={active && sidePanelVisible}>
        <ViewPreviewContext value={sidePreview.previewing}>
          <WorkbenchChrome>
            <WorkbenchSidePanelRegionPortal workbench={workbench} sidePanelHost={sidePanelHost} />
          </WorkbenchChrome>
        </ViewPreviewContext>
      </ViewActivityContext>
    </>
  );
};

const ProjectPanels = (props: WorkbenchProps) => {
  const { root, pending } = useInitialResource(Boolean(props.prioritizeResource));
  return (
    <InitialResourcePending value={pending}>
      <WorkbenchPanelViewHosts workbench={props.workbench}>
        <WorkbenchPanelMenuHosts workbench={props.workbench}>
          <WorkbenchContent {...props} frameRef={root} />
        </WorkbenchPanelMenuHosts>
      </WorkbenchPanelViewHosts>
    </InitialResourcePending>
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
            <UiScopeRoot>
              {props.singleTab ? (
                <WorkbenchSingleTab
                  workbench={props.workbench}
                  titleBar={props.titleBar}
                  renderParamField={props.renderParamField}
                  {...props.singleTab}
                />
              ) : (
                <WorkbenchTabDragProvider workbench={props.workbench}>
                  <WorkbenchThemeScope h="full" minH="0" minW="0" w="full">
                    {props.catalogPending ? (
                      <CatalogNavigation workbench={props.workbench} />
                    ) : (
                      <ProjectPanels {...props} />
                    )}
                    <WorkbenchCommandPaletteHost
                      workbench={props.workbench}
                      renderParamField={props.renderParamField}
                    />
                    <WorkbenchKeybindingDispatcher workbench={props.workbench} />
                    <WorkbenchKeyboardLayer workbench={props.workbench} />
                  </WorkbenchThemeScope>
                </WorkbenchTabDragProvider>
              )}
            </UiScopeRoot>
          </WorkbenchThemeProvider>
        </HostStorageScope>
      </UiScopeProvider>
    </ViewActivityContext>
  );
};
