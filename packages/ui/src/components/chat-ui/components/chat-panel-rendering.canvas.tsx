import { Button } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useRef, useState } from "react";
import { updateStreamingTextPart } from "../performance/chat-performance-fixtures";
import { defaultChatPanelProps, markAfterPaint, streamMessages } from "../performance/chat-performance-story-utils";
import { chatRenderingFixtures, renderingStreamTail } from "../performance/chat-rendering-fixtures";
import { ChatPanel } from "./chat-panel";
import type { SessionMessage } from "./message-types";

const meta: CanvasMeta<typeof ChatPanel> = {
  title: "UI V1/Design system/Patterns/Chat/Chat panel rendering",
  component: ChatPanel,
  fullscreen: true,
};
export default meta;
type Story = CanvasFrame<typeof ChatPanel>;
function RenderingBenchmark() {
  const [messages, setMessages] = useState<SessionMessage[]>([]);
  const [identity, setIdentity] = useState("primary");
  const [hidden, setHidden] = useState(false);
  const [streaming, setStreaming] = useState(false);
  const streamCount = useRef(0);
  const mount = (name: string) => {
    setIdentity(name);
    setMessages(chatRenderingFixtures[name]);
    setStreaming(false);
    setHidden(false);
    streamCount.current = 0;
  };
  const stream = async () => {
    streamCount.current += 1;
    const suffix = streamCount.current === 1 ? "" : `-${streamCount.current}`;
    setStreaming(true);
    await streamMessages({
      messages: renderingStreamTail.map((message) => ({ ...message, id: message.id + suffix })),
      isCancelled: () => false,
      appendMessage: (message) => setMessages((current) => [...current, message]),
      updateText: (messageId, partIndex, text) =>
        setMessages((current) => updateStreamingTextPart(current, messageId, partIndex, text)),
    });
    setStreaming(false);
    markAfterPaint("chat-rendering:stream-complete");
  };
  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column" }}>
      <div className="pstdio-row" style={{ flexWrap: "wrap", padding: "var(--pstdio-space-lg)" }}>
        {Object.keys(chatRenderingFixtures).map((name) => (
          <Button key={name} onClick={() => mount(name)}>
            {name}
          </Button>
        ))}
        <Button onClick={() => setIdentity((current) => (current === "secondary" ? "primary" : "secondary"))}>
          Switch session
        </Button>
        <Button onClick={() => setHidden((current) => !current)}>{hidden ? "Show chat" : "Hide chat"}</Button>
        <Button onClick={() => void stream()} disabled={streaming}>
          Stream response
        </Button>
      </div>
      <div data-testid="rendering-chat" style={{ flex: "1", minHeight: 0, display: hidden ? "none" : "block" }}>
        <ChatPanel conversationKey={identity} messages={messages} streaming={streaming} {...defaultChatPanelProps} />
      </div>
    </div>
  );
}
export const RenderingWorkloads: Story = {
  id: "patterns-chat-chat-panel-rendering--rendering-workloads",
  description:
    "Only changed message content and row geometry need fresh rendering during a stream. Completed visible rows retain their layout, sticky behavior, animations and actions while another response changes. Shared theme classes keep row placement and spacing stable through each measured update.",
  render: () => <RenderingBenchmark />,
};
export const LongTurnScrolling: Story = {
  id: "patterns-chat-chat-panel-rendering--long-turn-scrolling",
  render: RenderingWorkloads.render,
};
export const ContinuousScrolling: Story = {
  id: "patterns-chat-chat-panel-rendering--continuous-scrolling",
  render: RenderingWorkloads.render,
};
