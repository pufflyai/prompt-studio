import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { CoreComponents } from "./core-components";
import { SolarizedChat } from "./solarized-chat.examples";

const meta = {
  title: "Extensions/Themes/Preview",
  fullscreen: true,
  component: CoreComponents,
  args: { section: "all" },
} satisfies CanvasMeta<typeof CoreComponents>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const Core: Story = {
  id: "themes-single-theme--core",
};

export const Chat = {
  name: "Chat",
  args: { sidePanel: false },
  controls: { sidePanel: { type: "boolean", label: "Side panel" } },
  render: ({ sidePanel }: { sidePanel: boolean }) => (
    <SolarizedChat surface={sidePanel ? "bg.panel" : "bg"} width={sidePanel ? "80" : "chat-content"} />
  ),
};
