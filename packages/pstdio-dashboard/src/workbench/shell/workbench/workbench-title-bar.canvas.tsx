import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { WindowTitleBar } from "@pstdio/ui";
import { createWorkbench } from "../../model";
import { createPolicyWorkbench } from "../region/panel-policy.fixture";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { FullscreenControls } from "./fullscreen-controls";
import { Workbench } from "./workbench";
import { WorkbenchPanelToggles } from "./workbench-panel-toggles";

const meta = {
  title: "UI V1/Product/Workbench/Title bar",
  component: Workbench,
  description:
    "The host can place title-bar content above every workbench region. The slot shares the active workbench theme and remains visible across modes.",
  fullscreen: true,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <div style={{ height: "100vh" }}>
          <Story />
        </div>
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
        <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
          Prompt Studio
        </p>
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
          <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
            Project tabs
          </p>
        </WindowTitleBar>
      ),
    };
  })(),
};
