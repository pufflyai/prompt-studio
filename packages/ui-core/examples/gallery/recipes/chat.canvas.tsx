import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Chat as ChatPanel } from "../chat";
import { Gallery } from "../gallery-frame";

export default {
  title: "Recipes/Chat",
  fullscreen: true,
} satisfies CanvasMeta;

export const Chat = {
  name: "Chat",
  args: { longHistory: false },
  controls: { longHistory: { type: "boolean", label: "Long conversation" } },
  render: ({ longHistory }, { theme }) => (
    <Gallery canvasTheme={theme} title="Chat">
      <ChatPanel key={String(longHistory)} longHistory={longHistory} />
    </Gallery>
  ),
} satisfies CanvasFrame;
