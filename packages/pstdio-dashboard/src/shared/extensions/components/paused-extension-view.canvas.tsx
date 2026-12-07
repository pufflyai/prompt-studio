import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { PausedExtensionView } from "./paused-extension-view";

const meta = {
  title: "UI V1/Product/Workbench/Views/Paused extension",
  component: PausedExtensionView,
  args: { installedExtensionId: "example", name: "Example tool" },
} satisfies CanvasMeta<typeof PausedExtensionView>;
export default meta;
type Story = CanvasFrame<typeof meta>;
// A view in a panel gets the full empty state.
export const Panel: Story = {
  id: "extensions-paused-extension-view--panel",
  decorators: [
    (Story) => (
      <div style={{ height: "42rem", width: "100%", border: "1px solid var(--pstdio-border-subtle)" }}>
        <Story />
      </div>
    ),
  ],
};
// A view in a header or status bar shrinks to one line.
export const Chrome: Story = {
  id: "extensions-paused-extension-view--chrome",
  decorators: [
    (Story) => (
      <div
        style={{
          height: "calc(var(--ui-spacing) * 10)",
          width: "100%",
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
        }}
      >
        <Story />
      </div>
    ),
  ],
};
