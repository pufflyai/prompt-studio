/** @jsxImportSource @emotion/react */
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { type ChatMessage, ChatMessageList } from "@pstdio/ui-core/components";
import { Gallery } from "../gallery-frame";

const turns = [
  [
    "What is changing in the dashboard?",
    "The release adds a shared Workbench, with the project tree and session panels.",
  ],
  [
    "Check how the navigator behaves.",
    "Project pages can move between the header, the main list, and the footer. Named groups keep related pages together.",
  ],
  [
    "How do I attach the release notes?",
    "Use the paperclip below the draft, then search for the release notes by filename or path.",
  ],
  [
    "What should I check next?",
    "Compare the dark and light themes, then try the parameter form using only the keyboard.",
  ],
];
const messages: ChatMessage[] = turns.flatMap(([text, reply]) => [
  { kind: "user", text },
  { kind: "assistant", text: reply },
]);

export default { title: "Recipes/Chat outline" } satisfies CanvasMeta;
export const Conversation = {
  render: (_args, { theme }) => (
    <Gallery canvasTheme={theme} title="Conversation">
      <div css={{ display: "grid", blockSize: "18rem" }}>
        <ChatMessageList messages={messages} />
      </div>
    </Gallery>
  ),
} satisfies CanvasFrame;
