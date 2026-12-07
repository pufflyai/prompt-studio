import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { RendererReadNotice } from "./renderer-read-notice";

const meta = {
  title: "UI V1/Product/Workbench/Views/Read failure",
  component: RendererReadNotice,
  args: { error: "The view could not be refreshed. Try again.", retry: () => {} },
} satisfies CanvasMeta<typeof RendererReadNotice>;
export default meta;
type Story = CanvasFrame<typeof RendererReadNotice>;
export const InitialFailure: Story = {
  id: "renderers-read-failure--initial-failure",
  args: { initial: true },
};
export const RetainedContent: Story = {
  id: "renderers-read-failure--retained-content",
  render: (args) => (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", position: "relative" }}>
      <RendererReadNotice {...args} />
      <p>Previously loaded content remains visible.</p>
    </div>
  ),
};
