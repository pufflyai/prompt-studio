import { Skeleton, Stack } from "@chakra-ui/react";
import { ChatMessage } from "./ai-message";

interface SkeletonLinesProps {
  widths: string[];
}

const SkeletonLines = (props: SkeletonLinesProps) => {
  const { widths } = props;

  return (
    <div className="pstdio-stack" style={{ gap: "var(--pstdio-space-md)", width: "100%" }}>
      {widths.map((width, index) => (
        <Skeleton key={`${width}-${index}`} height="3" width={width} borderRadius="xs" />
      ))}
    </div>
  );
};

export const ChatSkeleton = () => {
  return (
    <Stack layerStyle="chatContent" minH="full" py="xs" gap="0">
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
    </Stack>
  );
};
