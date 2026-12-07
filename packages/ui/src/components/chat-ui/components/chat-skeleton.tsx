import { Skeleton } from "@pstdio/ui-core/components";
import "./ai-conversation.css";
import { ChatMessage } from "./ai-message";

interface SkeletonLinesProps {
  widths: string[];
}

const SkeletonLines = (props: SkeletonLinesProps) => {
  const { widths } = props;

  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-md)", width: "100%" }}>
      {widths.map((width, index) => (
        <Skeleton key={`${width}-${index}`} style={{ height: "0.75rem", width }} />
      ))}
    </div>
  );
};

export const ChatSkeleton = () => {
  return (
    <div className="pstdio-conversation-column" style={{ minHeight: "100%", paddingBlock: "var(--pstdio-space-xs)" }}>
      <ChatMessage.Root from="user">
        <ChatMessage.Content from="user">
          <SkeletonLines widths={["72%", "46%"]} />
        </ChatMessage.Content>
      </ChatMessage.Root>
      <ChatMessage.Root from="assistant">
        <ChatMessage.Content from="assistant">
          <SkeletonLines widths={["76%", "62%", "40%"]} />
        </ChatMessage.Content>
      </ChatMessage.Root>
    </div>
  );
};
