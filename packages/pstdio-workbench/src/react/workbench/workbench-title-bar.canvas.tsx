import { Box, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { WindowTitleBar } from "@pstdio/ui";
import { createWorkbench } from "pstdio-dashboard/workbench-source/model/index.ts";
import { createPolicyWorkbench } from "pstdio-dashboard/workbench-source/shell/region/panel-policy.fixture.tsx";
import { WorkbenchThemeProvider } from "pstdio-dashboard/workbench-source/shell/theme/workbench-theme-provider.tsx";
import { FullscreenControls } from "pstdio-dashboard/workbench-source/shell/workbench/fullscreen-controls.tsx";
import { Workbench } from "pstdio-dashboard/workbench-source/shell/workbench/workbench.tsx";
import { WorkbenchPanelToggles } from "pstdio-dashboard/workbench-source/shell/workbench/workbench-panel-toggles.tsx";

const meta = {
  title: "Product/Workbench/Title bar",
  component: Workbench,
  description:
    "The host can place title-bar content above every workbench region. The slot shares the active workbench theme and remains visible across modes.",
  fullscreen: true,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Box height="100vh">
          <Story />
        </Box>
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof Workbench>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const HostTitle: Story = {
  id: "pstdio-workbench-reference-core-api-title-bar--host-title",
  args: {
    workbench: createWorkbench(),
    titleBar: (
      <WindowTitleBar platform="darwin">
        <Text textStyle="label/S/medium">Prompt Studio</Text>
      </WindowTitleBar>
    ),
  },
};
export const HostPanelControls: Story = {
  id: "pstdio-workbench-reference-core-api-title-bar--host-panel-controls",
  args: (() => {
    const workbench = createPolicyWorkbench();
    return {
      workbench,
      panelControlsPlacement: "host" as const,
      titleBar: (
        <WindowTitleBar
          platform="darwin"
          actions={
            <>
              <WorkbenchPanelToggles workbench={workbench} />
              <FullscreenControls workbench={workbench} />
            </>
          }
        >
          <Text textStyle="label/S/medium">Project tabs</Text>
        </WindowTitleBar>
      ),
    };
  })(),
};
