import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Chat as ChatPanel } from "../chat";
import { Gallery } from "../gallery-frame";

export default {
  title: "Recipes/Chat",
  fullscreen: true,
} satisfies CanvasMeta;

export const Chat = {
  name: "Chat",
  description:
    "Scroll up to the release-review prompt to expand it and see it stay pinned during its reply. Hover a message or focus its footer to see its date.",
  args: { longHistory: false },
  controls: { longHistory: { type: "boolean", label: "Long conversation" } },
  render: ({ longHistory }, { theme }) => (
    <Gallery canvasTheme={theme} title="Chat">
      <ChatPanel key={String(longHistory)} longHistory={longHistory} />
    </Gallery>
  ),
} satisfies CanvasFrame;
