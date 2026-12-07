import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button } from "@ui-sdk/react/button";
import { Input } from "@ui-sdk/react/input";
import { MessageCircle } from "lucide-react";
import { useState } from "react";
import { BubbleButton } from "./bubble-button";
import { BubblePanel } from "./bubble-panel";

const FloatingPanel = () => {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(!open)}>Toggle floating panel</Button>
      <BubbleButton isOpen={open} aria-label="Open Side Panel" onClick={() => setOpen(true)}>
        <MessageCircle />
      </BubbleButton>
      <BubblePanel isOpen={open} title="Side Panel" closeLabel="Minimize" onClose={() => setOpen(false)}>
        <div className="pstdio-stack" style={{ padding: "var(--pstdio-space-lg)" }}>
          <Input aria-label="Draft" placeholder="A draft stays here when minimized" />
        </div>
      </BubblePanel>
    </>
  );
};
const meta = {
  title: "UI V1/Design system/Components/Overlays/Bubble/Motion",
  component: FloatingPanel,
  fullscreen: true,
} satisfies CanvasMeta<typeof FloatingPanel>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const LauncherAndPanel: Story = {
  id: "components-overlays-bubble-motion--launcher-and-panel",
};
