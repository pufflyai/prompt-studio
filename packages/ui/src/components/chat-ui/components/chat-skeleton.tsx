import { Skeleton, Stack } from "@chakra-ui/react";
import { ChatMessage } from "./ai-message";

interface SkeletonLinesProps {
  widths: string[];
}

const SkeletonLines = (props: SkeletonLinesProps) => {
  const { widths } = props;

  return (
    <Stack gap="xs" w="full">
      {widths.map((width, index) => (
        <Skeleton key={`${width}-${index}`} height="3" width={width} borderRadius="xs" />
      ))}
    </Stack>
  );
};

export const ChatSkeleton = () => {
  return (
    <Stack layerStyle="chatContent" minH="full" py="xs" gap="0">
      <ChatMessage.Root from="user">
        <ChatMessage.Content from="user" width="70%">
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
