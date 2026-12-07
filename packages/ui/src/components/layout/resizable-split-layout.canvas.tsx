import { Box, Flex, Icon, IconButton, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Bot, GitBranch, MoreHorizontal, PanelLeft } from "lucide-react";
import type { ReactNode } from "react";
import { Header } from "@/components/layout/header";
import { PANEL_HEADER_CONTROL_SIZE } from "@/components/layout/panel-header.constants";
import { ResizableSplitLayout } from "@/components/layout/resizable-split-layout";

interface PanelCardProps {
  title: string;
  description: string;
  bg?: string;
}
const PanelCard = (props: PanelCardProps) => {
  const { title, description, bg = "bg.panel" } = props;
  return (
    <Flex direction="column" h="full" w="full" minH="0" minW="0" bg={bg} layerStyle="panel" overflow="hidden">
      <Header variant="narrow" flexShrink={0}>
        <Text textStyle="label/S/medium" truncate>
          {title}
        </Text>
        <IconButton
          size={PANEL_HEADER_CONTROL_SIZE}
          variant="ghost"
          aria-label="Panel actions"
          marginInlineStart="auto"
        >
          <Icon as={MoreHorizontal} boxSize="14px" />
        </IconButton>
      </Header>
      <div
        className="pstdio-flex"
        style={{
          flex: "1",
          minHeight: 0,
          alignItems: "center",
          justifyContent: "center",
          paddingInline: "var(--pstdio-space-lg)",
        }}
      >
        <Text fontSize="sm" color="fg.muted" textAlign="center">
          {description}
        </Text>
      </div>
    </Flex>
  );
};
const meta = {
  title: "UI V1/Design system/Components/Layout/Resizable split layout/Overview",
  component: ResizableSplitLayout,
  fullscreen: true,
  args: {
    resizablePanel: (
      <PanelCard title="Sidenav" description="Drag the grip. Double-click or press Home to collapse." bg="bg.subtle" />
    ),
    contentPanel: <PanelCard title="Main" description="Hover a separator for a moment to see the bar." />,
    defaultSizePx: 240,
    minSizePx: 160,
    maxSizePx: 480,
    contentMinSizePx: 320,
    resizeLabel: "Resize sidenav",
    style: { padding: "var(--pstdio-space-xs)" },
  },
  decorators: [
    (Story: () => ReactNode) => (
      <div
        style={{
          height: "100vh",
          width: "100vw",
          backgroundColor: "var(--ui-background)",
          color: "var(--ui-foreground)",
        }}
      >
        <Story />
      </div>
    ),
  ],
} satisfies CanvasMeta<typeof ResizableSplitLayout>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const LeftPanel: Story = {
  id: "components-layout-resizable-split-layout--left-panel",
};
export const BottomPanel: Story = {
  id: "components-layout-resizable-split-layout--bottom-panel",
  args: {
    resizableSide: "bottom",
    resizablePanel: <PanelCard title="Secondary Panel" description="resource · hideable" />,
    contentPanel: <PanelCard title="Main" description="resource · always on" />,
    defaultSizePx: 200,
    minSizePx: 96,
    contentMinSizePx: 200,
    resizeLabel: "Resize secondary panel",
  },
};
export const NotCollapsible: Story = {
  id: "components-layout-resizable-split-layout--not-collapsible",
  args: { collapsible: false },
};
export const CollapsedFrameStaysFixed: Story = {
  id: "components-layout-resizable-split-layout--collapsed-frame-stays-fixed",
  args: { collapsed: true, resizableSide: "right", style: { padding: 0 } },
  render: (args) => <ResizableSplitLayout {...args} data-testid="split-frame" />,
};
export const ResponsivePanels: Story = {
  id: "components-layout-resizable-split-layout--responsive-panels",
  args: { layout: { base: "stacked", lg: "split" }, collapsible: false },
  description: "Stack the panels below the large breakpoint while keeping both mounted.",
};
export const ContentFirstOnMobile: Story = {
  id: "components-layout-resizable-split-layout--content-first-on-mobile",
  args: { layout: { base: "stacked-reverse", lg: "split" }, collapsible: false },
};
export const ResponsiveNavigation: Story = {
  id: "components-layout-resizable-split-layout--responsive-navigation",
  args: { layout: { base: "content", lg: "split" }, collapsible: false },
  description: "Hide the resizable navigation panel on small screens while keeping content mounted.",
};
const ActivityRail = () => (
  <nav
    className="pstdio-flex"
    style={{
      flexDirection: "column",
      alignItems: "center",
      flexShrink: "0",
      width: "3.5rem",
      paddingBlock: "var(--pstdio-space-md)",
      gap: "var(--pstdio-space-xs)",
    }}
  >
    <IconButton size="sm" variant="subtle" aria-label="Files">
      <Icon as={PanelLeft} boxSize="18px" />
    </IconButton>
    <IconButton size="sm" variant="ghost" aria-label="Source control">
      <Icon as={GitBranch} boxSize="18px" />
    </IconButton>
    <IconButton size="sm" variant="ghost" aria-label="Agents">
      <Icon as={Bot} boxSize="18px" />
    </IconButton>
  </nav>
);
const StatusTray = () => (
  <footer
    className="pstdio-flex"
    style={{
      alignItems: "center",
      flexShrink: "0",
      height: "2rem",
      paddingInline: "var(--pstdio-space-lg)",
      gap: "var(--pstdio-space-lg)",
    }}
  >
    <Text fontSize="xs" color="fg.muted">
      main
    </Text>
    <Text fontSize="xs" color="fg.muted">
      3 files changed
    </Text>
    <Text fontSize="xs" color="fg.muted" marginInlineStart="auto">
      Claude Code · idle
    </Text>
  </footer>
);
// The workbench shell: flat activity rail, header row and status tray around
// rounded panel cards separated by grip handles.
const PanelShell = () => (
  <div
    className="pstdio-flex"
    style={{ flexDirection: "column", height: "100%", width: "100%", minHeight: 0, minWidth: 0 }}
  >
    <div className="pstdio-flex" style={{ flex: "1", minHeight: 0, minWidth: 0 }}>
      <ActivityRail />
      <Box flex="1" minH="0" minW="0" py="panel-gap" pr="panel-gap">
        <ResizableSplitLayout
          resizableSide="right"
          reopenOnDrag
          defaultSizePx={320}
          minSizePx={240}
          maxSizePx={560}
          contentMinSizePx={480}
          resizeLabel="Resize side panel"
          resizablePanel={<PanelCard title="Side Panel" description="project · chat" />}
          contentPanel={
            <ResizableSplitLayout
              reopenOnDrag
              defaultSizePx={240}
              minSizePx={160}
              maxSizePx={480}
              contentMinSizePx={320}
              resizeLabel="Resize sidenav"
              resizablePanel={<PanelCard title="Sidenav" description="project · resizable" bg="bg.subtle" />}
              contentPanel={
                <div
                  className="pstdio-flex"
                  style={{ flexDirection: "column", height: "100%", width: "100%", minHeight: 0, minWidth: 0 }}
                >
                  <Header variant="main" flexShrink={0} px="xs">
                    <Text textStyle="label/M/medium" truncate>
                      workspace A
                    </Text>
                  </Header>
                  <ResizableSplitLayout
                    flex="1"
                    minH="0"
                    resizableSide="bottom"
                    reopenOnDrag
                    defaultSizePx={200}
                    minSizePx={96}
                    maxSizePx={480}
                    contentMinSizePx={200}
                    resizeLabel="Resize secondary panel"
                    resizablePanel={<PanelCard title="Secondary Panel" description="resource · hideable" />}
                    contentPanel={<PanelCard title="main" description="resource · always on" />}
                  />
                </div>
              }
            />
          }
        />
      </Box>
    </div>
    <StatusTray />
  </div>
);
export const WorkbenchShell: Story = {
  id: "components-layout-resizable-split-layout--workbench-shell",
  description: "Drag any divider toward its edge to close the panel. Drag the divider inward to open and size it.",
  render: () => <PanelShell />,
};
export const LineSeparator: Story = {
  id: "components-layout-resizable-split-layout--line-separator",
  args: {
    separator: "line",
    style: { padding: 0 },
    resizablePanel: <PanelCard title="File list" description="Inner split: a 1px line instead of a grip." />,
    contentPanel: <PanelCard title="Diff" description="Hover the line to see the bar." />,
  },
};
