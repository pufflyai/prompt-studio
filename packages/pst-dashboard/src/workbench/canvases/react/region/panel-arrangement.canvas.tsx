import { Box, Button, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Activity, useState } from "react";
import { createArrangementWorkbench } from "../../../shell/region/panel-arrangement-workbench";
import { createWorkbenchTerminalModule } from "../../../shell/terminal/terminal-module";
import { WorkbenchThemeProvider } from "../../../shell/theme/workbench-theme-provider";
import { frame, variants } from "../../example-frame";
import { WorkbenchStory } from "../../examples/workbench-story";
import * as DropFeedbackExamples from "./drop-feedback.examples";
import * as WholePanelPlacementExamples from "./whole-panel-placement.examples";

const meta = {
  component: WorkbenchStory,
  fullscreen: true,
} satisfies CanvasMeta<typeof WorkbenchStory>;

type Story = CanvasFrame<typeof meta>;
const HeaderlessMainState: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--headerless-main",
  args: { workbench: createArrangementWorkbench() },
};
const headerlessWebview = (
  <Box asChild h="full" minH="full" w="full">
    <iframe
      title="Headerless webview"
      sandbox="allow-scripts"
      srcDoc={`<!doctype html><html
            ondragover="event.preventDefault()"
            ondrop="event.preventDefault(); document.querySelector('output').textContent = event.dataTransfer.files[0]?.name">
          <body><h1>Headerless webview</h1>
            <input aria-label="Webview draft" placeholder="Edit this draft before dragging a tab">
            <p>Drop a file anywhere in this webview.</p>
            <output aria-label="Dropped file"></output>
          </body></html>`}
    />
  </Box>
);
const HeaderlessWebview: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--headerless-webview",
  args: { workbench: createArrangementWorkbench(false, headerlessWebview) },
};
// No other panel takes this page, so dragging its header moves the whole of Main.
const fixedPageWorkbench = createArrangementWorkbench(false, headerlessWebview);
fixedPageWorkbench.views.registerView({
  id: "output",
  title: "Output",
  body: { kind: "react", render: () => <Text p="md">Output</Text> },
});
fixedPageWorkbench.modePlacements.registerPlacement({
  id: "output",
  ref: { kind: "placement", extensionId: "preview", id: "output" },
  modeId: "arrangement",
  region: "secondary",
  item: { kind: "view", view: { kind: "view", id: "output" }, presence: "fixed" },
});
fixedPageWorkbench.modes.getMode("arrangement")!.regionSettings = {
  side: { acceptsTabs: false },
  secondary: { acceptsTabs: false },
};
const FixedPageWebviewState: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--fixed-page-webview",
  args: { workbench: fixedPageWorkbench },
};
const Crowded: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--crowded",
  args: { workbench: createArrangementWorkbench(true) },
};
const secondaryWorkbench = createArrangementWorkbench();
const secondarySession = secondaryWorkbench.layout
  .getLayout()
  .regions.side.widgets.find((widget) => widget.tabRetention === "preview")!;
secondaryWorkbench.movePanel(secondarySession.widgetId, "secondary");
const SecondarySession: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--secondary-session",
  args: { workbench: secondaryWorkbench },
};
const shortDestination = createArrangementWorkbench();
const shortTab = shortDestination.layout.getLayout().regions.side.widgets[0]!;
shortDestination.movePanel(shortTab.widgetId, "secondary");
shortDestination.layout.updateWidgetPlacement(shortTab.widgetId, {
  title: "T",
  resource: { ...shortTab.resource!, label: "T" },
});
const ShortDestinationTab: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--short-destination-tab",
  args: { workbench: shortDestination },
};
const movedPageWorkbench = createArrangementWorkbench();
for (const session of movedPageWorkbench.layout.getLayout().regions.side.widgets)
  movedPageWorkbench.closePlacement(session.placementIdentity!);
movedPageWorkbench.movePanel(movedPageWorkbench.pages.getContent()!.widgetId, "side");
const MovedSingleView: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--moved-single-view",
  args: { workbench: movedPageWorkbench },
};
const floatingWorkbench = createArrangementWorkbench();
floatingWorkbench.registerModule(createWorkbenchTerminalModule());
floatingWorkbench.views.registerView({
  id: "connection",
  title: "Connection",
  body: { kind: "react", render: () => <Button size="xs">Cloud status</Button> },
});
floatingWorkbench.statusBar.registerItem({ id: "connection.status-bar-item", viewId: "connection", slot: "trailing" });
floatingWorkbench.sidePanel.setMode("floating");
const DetachedSideState: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--detached-side",
  description:
    "Open the Add panel dropdown or a tab context menu to create a session without dragging the floating panel. Both movement modes preserve menu activation and drafts. Drag the header in Snap to alignment mode to show the drop targets in place of the resize handles.",
  args: { workbench: floatingWorkbench },
};
const terminalWorkbench = createArrangementWorkbench();
terminalWorkbench.registerModule(createWorkbenchTerminalModule());
terminalWorkbench.shellPlacements.openPlacement({
  placementId: "workbench.terminal",
  resource: { type: "terminal", id: "restored-terminal", label: "Restored terminal" },
  title: "Restored terminal",
  open: "pin",
});
terminalWorkbench.shell.setRegionOpen("secondary", true);
const TerminalIcons: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--terminal-icons",
  args: { workbench: terminalWorkbench },
};
const previewInsertionWorkbench = createArrangementWorkbench();
const draggedPreview = previewInsertionWorkbench.layout
  .getLayout()
  .regions.side.widgets.find((widget) => widget.tabRetention === "preview")!;
previewInsertionWorkbench.movePanel(draggedPreview.widgetId, "secondary");
void previewInsertionWorkbench.navigation.openTarget({
  kind: "panel",
  panel: { kind: "placement", extensionId: "preview", id: "sessions" },
  resource: { type: "session", id: "kept-preview", label: "Unpinned session to keep" },
  open: "preview",
});
const PreviewInsertion: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--preview-insertion",
  args: { workbench: previewInsertionWorkbench },
};
const neverOpenedBottom = createArrangementWorkbench(false, undefined, false);
const ClosedBottomState: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--closed-bottom",
  args: { workbench: neverOpenedBottom },
};
const closedSide = createArrangementWorkbench(false, undefined, false, "secondary");
const ClosedSideState: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--closed-side",
  args: { workbench: closedSide },
};
const closedReversed = createArrangementWorkbench(false, undefined, false, "secondary");
closedReversed.shell.repositionPanel("side", "left");
closedReversed.shell.repositionPanel("secondary", "top");
const ClosedReversed: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--closed-reversed",
  args: { workbench: closedReversed },
};
const positioned = createArrangementWorkbench();
positioned.shell.repositionPanel("side", "left");
positioned.shell.repositionPanel("secondary", "top");
const Repositioned: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--repositioned",
  args: { workbench: positioned },
};
const closedLeftSide = createArrangementWorkbench(false, undefined, false, "secondary");
closedLeftSide.shell.repositionPanel("side", "left");
const ClosedLeftSide: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--closed-left-side",
  args: { workbench: closedLeftSide },
};
const closedTopBottom = createArrangementWorkbench(false, undefined, false);
closedTopBottom.shell.repositionPanel("secondary", "top");
const ClosedTopBottom: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--closed-top-bottom",
  args: { workbench: closedTopBottom },
};
const createLastTabWorkbench = (region: "side" | "secondary", movable = true) => {
  // Keep a live unpinned editor as the only tab, so its drag can move the panel.
  const workbench = createArrangementWorkbench(false, undefined, false, region);
  const pinned = workbench.layout
    .getLayout()
    .regions[region].widgets.find((widget) => widget.tabRetention === "persistent")!;
  workbench.closePlacement(pinned.placementIdentity!);
  workbench.modes.getMode("arrangement")!.regionSettings = { [region]: { movable } };
  return workbench;
};
const LastSideTabState: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--last-side-tab",
  args: { workbench: createLastTabWorkbench("side") },
};
const LastBottomTab: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--last-bottom-tab",
  args: { workbench: createLastTabWorkbench("secondary") },
};
const FixedLastSideTab: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--fixed-last-side-tab",
  args: { workbench: createLastTabWorkbench("side", false) },
};
const FixedLastBottomTab: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--fixed-last-bottom-tab",
  args: { workbench: createLastTabWorkbench("secondary", false) },
};
const bottomTabsWorkbench = createArrangementWorkbench(false, undefined, false, "secondary");
bottomTabsWorkbench.shellPlacements.registerPlacement({
  id: "navigation",
  region: "sidenav",
  item: { kind: "view", view: { kind: "view", id: "page" }, presence: "fixed" },
});
const BottomTabsState: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--bottom-tabs",
  description:
    "Close panels with their header toggles or by dragging their dividers to the edge. Drag inward to reopen.",
  args: { workbench: bottomTabsWorkbench },
};
const SessionSwitchWorkbench = (props: { workbench: ReturnType<typeof createArrangementWorkbench> }) => {
  const { workbench } = props;
  const [open, setOpen] = useState(true);
  const [visible, setVisible] = useState(true);
  return (
    <WorkbenchThemeProvider>
      <Button onClick={() => setOpen(false)}>Close example workbench</Button>
      <Button onClick={() => setVisible(!visible)}>{visible ? "Hide workbench" : "Show workbench"}</Button>
      {open ? (
        <Activity mode={visible ? "visible" : "hidden"}>
          <WorkbenchStory workbench={workbench} />
        </Activity>
      ) : (
        <Text>Workbench closed</Text>
      )}
    </WorkbenchThemeProvider>
  );
};
const SessionSwitchKeepsMainView: Story = {
  id: "pstdio-workbench-reference-core-api-panel-arrangement--session-switch-keeps-main-view",
  args: {
    workbench: createArrangementWorkbench(
      false,
      <Box asChild h="full" w="full">
        <iframe title="Retained Timeline" srcDoc='<input aria-label="Unsaved Timeline draft">' />
      </Box>,
    ),
  },
  render: (args) => <SessionSwitchWorkbench workbench={args.workbench} />,
};

export default { title: "Product/Workbench/Panels/Layout" };

export const HeaderlessMain = {
  name: "Layout",
  fullscreen: true,
  ...variants(meta, {
    "Headerless main": HeaderlessMainState,
    "Headerless webview": HeaderlessWebview,
    Crowded: Crowded,
    "Secondary session": SecondarySession,
    "Short destination tab": ShortDestinationTab,
    "Moved single view": MovedSingleView,
    "Terminal icons": TerminalIcons,
    "Preview insertion": PreviewInsertion,
  }),
};

export const ClosedSide = {
  name: "Closed panels",
  fullscreen: true,
  ...variants(meta, {
    "Closed side": ClosedSideState,
    "Closed reversed": ClosedReversed,
    Repositioned: Repositioned,
    "Closed left side": ClosedLeftSide,
    "Closed top bottom": ClosedTopBottom,
  }),
};

export const LastSideTab = {
  name: "Last tab",
  fullscreen: true,
  ...variants(meta, {
    "Last side tab": LastSideTabState,
    "Last bottom tab": LastBottomTab,
    "Fixed last side tab": FixedLastSideTab,
    "Fixed last bottom tab": FixedLastBottomTab,
    "Session switch keeps main view": SessionSwitchKeepsMainView,
  }),
};

export const FixedPageWebview = { name: "Fixed page webview", fullscreen: true, ...frame(meta, FixedPageWebviewState) };

export const DetachedSide = { name: "Detached side", fullscreen: true, ...frame(meta, DetachedSideState) };

export const ClosedBottom = { name: "Closed bottom", fullscreen: true, ...frame(meta, ClosedBottomState) };

export const BottomTabs = { name: "Bottom tabs", fullscreen: true, ...frame(meta, BottomTabsState) };

export const DropFeedback = {
  name: "Drop feedback",
  fullscreen: true,
  ...variants(DropFeedbackExamples.default, {
    "Preview insertion": DropFeedbackExamples.PreviewInsertion,
    "Dark preview insertion": DropFeedbackExamples.DarkPreviewInsertion,
    "Pinned insertion": DropFeedbackExamples.PinnedInsertion,
    "Floating insertion": DropFeedbackExamples.FloatingInsertion,
  }),
};

export const Dark = {
  name: "Panel placement",
  fullscreen: true,
  ...variants(WholePanelPlacementExamples.default, {
    Dark: WholePanelPlacementExamples.Dark,
    Reversed: WholePanelPlacementExamples.Reversed,
    Restricted: WholePanelPlacementExamples.Restricted,
    "Move actions": WholePanelPlacementExamples.MoveActions,
    "Reversed move actions": WholePanelPlacementExamples.ReversedMoveActions,
  }),
};

export const Interactive = {
  name: "Move an entire panel",
  fullscreen: true,
  ...frame(WholePanelPlacementExamples.default, WholePanelPlacementExamples.Interactive),
};

export const EmbeddedNavigation = {
  name: "Embedded navigation",
  fullscreen: true,
  ...frame(WholePanelPlacementExamples.default, WholePanelPlacementExamples.EmbeddedNavigation),
};
