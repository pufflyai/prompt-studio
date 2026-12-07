import { Button } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { ResizableSplitLayout } from "./resizable-split-layout";
import type { ResizableSplitSide } from "./resizable-split-layout.geometry";

const MotionPanel = (props: { side?: ResizableSplitSide }) => {
  const { side = "right" } = props;
  const [collapsed, setCollapsed] = useState(true);
  return (
    <div className="pstdio-stack" style={{ height: "calc(var(--ui-spacing) * 96)", gap: "var(--pstdio-space-lg)" }}>
      <Button onClick={() => setCollapsed(!collapsed)}>Toggle panel</Button>
      <ResizableSplitLayout
        resizableSide={side}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        defaultSizePx={240}
        minSizePx={120}
        contentMinSizePx={160}
        resizablePanel={
          <div style={{ height: "100%", backgroundColor: "var(--pstdio-surface-subtle)" }}>
            <p>Saved size content</p>
          </div>
        }
        contentPanel={
          <div>
            <p>Main content</p>
          </div>
        }
      />
    </div>
  );
};
const meta = {
  title: "UI V1/Design system/Components/Layout/Resizable split layout/Motion",
  component: MotionPanel,
  description: "Resize a divider, drag it closed, then reopen. The content should fill the restored panel.",
} satisfies CanvasMeta<typeof MotionPanel>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const Right: Story = {
  id: "components-layout-resizable-split-layout-motion--right",
};
export const Left: Story = {
  id: "components-layout-resizable-split-layout-motion--left",
  ...Right,
  args: { side: "left" },
};
export const Bottom: Story = {
  id: "components-layout-resizable-split-layout-motion--bottom",
  ...Right,
  args: { side: "bottom" },
};
export const Top: Story = {
  id: "components-layout-resizable-split-layout-motion--top",
  ...Right,
  args: { side: "top" },
};
