import { Box, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { WindowTitleBar } from "@pstdio/ui";
import { createWorkbench } from "../../../model/index";
import { WorkbenchAppHeaderSlot } from "../../../shell/header/app-header-slot";
import { createPolicyWorkbench } from "../../../shell/region/panel-policy.fixture";
import { WorkbenchThemeProvider } from "../../../shell/theme/workbench-theme-provider";
import { FullscreenControls } from "../../../shell/workbench/fullscreen-controls";
import { Workbench } from "../../../shell/workbench/workbench";
import { WorkbenchPanelToggles } from "../../../shell/workbench/workbench-panel-toggles";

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
          <WorkbenchAppHeaderSlot workbench={workbench} root={<Text textStyle="label/S/medium">Project</Text>} />
        </WindowTitleBar>
      ),
    };
  })(),
};
