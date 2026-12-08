import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { type ChatExample, Chat as ChatPanel, chatExamples } from "../chat";
import { Gallery } from "../gallery-frame";

export default { title: "Recipes/Chat", fullscreen: true } satisfies CanvasMeta;

interface ExampleProps {
  scenario: ChatExample;
  longHistory: boolean;
  narrow: boolean;
}

export const Chat = {
  name: "Chat",
  description: "Use Scenario in the Frame editor to switch conversations.",
  args: { scenario: "Conversation", longHistory: false, narrow: false },
  controls: {
    scenario: { type: "select", label: "Scenario", options: chatExamples.map((value) => ({ value, label: value })) },
    longHistory: { type: "boolean", label: "Long conversation" },
    narrow: { type: "boolean", label: "Narrow conversation" },
  },
  render: ({ scenario, longHistory, narrow }, { theme }) => (
    <Gallery canvasTheme={theme} fill>
      <ChatPanel key={`${scenario}:${longHistory}`} example={scenario} longHistory={longHistory} narrow={narrow} />
    </Gallery>
  ),
} satisfies CanvasFrame<ExampleProps>;
