import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { ChatPanel } from "./chat-panel";

const meta: CanvasMeta<typeof ChatPanel> = {
  title: "UI V1/Design system/Patterns/Chat/Chat panel/Working indicator",
  component: ChatPanel,
  render: (args) => (
    <div style={{ width: "36rem", height: "36rem" }}>
      <ChatPanel {...args} />
    </div>
  ),
  args: {
    conversationKey: "work-timer",
    messages: [{ id: "request", role: "user", parts: [{ type: "text", text: "Complete the task." }] }],
    streaming: true,
    emptyStateTitle: "No messages",
    emptyStateDescription: "Start a conversation.",
    chatInputPlaceholder: "Reply...",
  },
};
export default meta;
type Story = CanvasFrame<typeof ChatPanel>;
export const WithoutAnchor: Story = {
  id: "patterns-chat-chat-panel-working-indicator--without-anchor",
};
export const AnchoredRun: Story = {
  id: "patterns-chat-chat-panel-working-indicator--anchored-run",
  args: { streamingStartedAt: Date.now() - 5 * 60000 },
};
