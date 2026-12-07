import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ChatPanel } from "./chat-panel";

const meta = {
  title: "UI V1/Design system/Patterns/Chat/Queued submission",
  component: ChatPanel,
  decorators: [
    (Story) => (
      <div style={{ height: "100%", minHeight: "32rem", maxWidth: "40rem" }}>
        <Story />
      </div>
    ),
  ],
  args: {
    messages: [],
    streaming: true,
    queuedFollowUps: [
      { id: "saved", position: 1, revision: "saved", prompt: "Review the current changes" },
      {
        id: "sending",
        prompt: "Add a browser check",
        sending: true,
        attachments: [{ id: "notes", name: "notes.txt" }],
      },
    ],
    onQueuedFollowUpUpdate: () => {},
    onQueuedFollowUpRemove: () => {},
    onQueuedFollowUpMove: () => {},
  },
} satisfies CanvasMeta<typeof ChatPanel>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const Sending: Story = {
  id: "patterns-chat-queued-submission--sending",
};
export const LiveInput: Story = {
  id: "patterns-chat-queued-submission--live-input",
  args: {
    messages: [
      { id: "working", role: "assistant", parts: [{ type: "text", text: "Reviewing the changes." }] },
      { id: "delivery", role: "user", parts: [{ type: "text", text: "Check the keyboard interaction too." }] },
    ],
    queuedFollowUps: [{ id: "saved", position: 1, revision: "saved", prompt: "Write the release notes" }],
  },
};
