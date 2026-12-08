/** @jsxImportSource @emotion/react */

import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@pstdio/ui-core/components";
import { useState } from "react";
import { type ChatExample, Chat as ChatPanel, chatExamples } from "../chat";
import { Gallery } from "../gallery-frame";

export default { title: "Recipes/Chat", fullscreen: true } satisfies CanvasMeta;

interface ExampleProps {
  longHistory: boolean;
  narrow: boolean;
}

const Example = ({ theme, longHistory, narrow }: ExampleProps & { theme: CanvasTheme }) => {
  const [example, setExample] = useState<ChatExample>("Conversation");
  return (
    <Gallery canvasTheme={theme}>
      <div css={{ inlineSize: "min(100%, 16rem)" }}>
        <Select<ChatExample> value={example} onValueChange={(value) => value && setExample(value)}>
          <SelectTrigger aria-label="Chat example">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {chatExamples.map((value) => (
              <SelectItem key={value} value={value}>
                {value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <ChatPanel key={`${example}:${longHistory}`} example={example} longHistory={longHistory} narrow={narrow} />
    </Gallery>
  );
};

export const Chat = {
  name: "Chat",
  description: "Choose an example to explore the transcript, composer, queued follow-ups, approvals, and questions.",
  args: { longHistory: false, narrow: false },
  controls: {
    longHistory: { type: "boolean", label: "Long conversation" },
    narrow: { type: "boolean", label: "Narrow conversation" },
  },
  render: ({ longHistory, narrow }, { theme }) => <Example theme={theme} longHistory={longHistory} narrow={narrow} />,
} satisfies CanvasFrame<ExampleProps>;
