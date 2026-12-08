import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { createPolicyWorkbench } from "pstdio-dashboard/workbench-source/shell/region/panel-policy.fixture.tsx";
import { WorkbenchStory } from "../../examples/workbench-story";

const meta = {
  title: "Product/Workbench/Panels/Panel policy",
  component: WorkbenchStory,
  fullscreen: true,
} satisfies CanvasMeta<typeof WorkbenchStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const SharedControls: Story = {
  id: "pstdio-workbench-reference-core-api-panel-policy--shared-controls",
  args: { workbench: createPolicyWorkbench() },
};
export const HiddenHeaders: Story = {
  id: "pstdio-workbench-reference-core-api-panel-policy--hidden-headers",
  args: { workbench: createPolicyWorkbench({ showHeader: false }) },
};
export const RestrictedPanels: Story = {
  id: "pstdio-workbench-reference-core-api-panel-policy--restricted-panels",
  args: {
    workbench: createPolicyWorkbench({
      canOpen: true,
      canClose: false,
      acceptsTabs: false,
      resizable: false,
      floatable: false,
    }),
  },
};
export const LegacyHeaders: Story = {
  id: "pstdio-workbench-reference-core-api-panel-policy--legacy-headers",
  args: { workbench: createPolicyWorkbench({ showHeader: false }, true) },
};
export const FloatingHeader: Story = {
  id: "pstdio-workbench-reference-core-api-panel-policy--floating-header",
  args: {
    workbench: (() => {
      const w = createPolicyWorkbench();
      w.shell.setSidePanelPresentation("floating");
      return w;
    })(),
  },
};
