import { Box, HStack, Stack, Text } from "@chakra-ui/react";
import { Avatar } from "./pigeon";
import type { PigeonThread } from "./pigeon-data";
import { RowButton } from "./row-button";

interface PigeonInboxRowProps {
  thread: PigeonThread;
  selected: boolean;
  onOpen(): void;
}

export const PigeonInboxRow = (props: PigeonInboxRowProps) => {
  const { thread, selected, onOpen } = props;
  return (
    <RowButton
      aria-label={`Open message: ${thread.subject}`}
      aria-pressed={selected}
      alignItems="flex-start"
      gap="xs"
      px="xs"
      py="xs"
      borderTopWidth="1px"
      borderColor="border.subtle"
      bg={selected ? "bg.active" : undefined}
      _hover={{ bg: selected ? "bg.active" : "bg.hover" }}
      onClick={onOpen}
    >
      <Avatar name={thread.sender} />
      <Stack gap="0.5" flex="1" minW="0">
        <HStack justify="space-between" gap="xs">
          <Text truncate fontWeight="bold">
            {thread.sender}
          </Text>
          <Text flexShrink={0} fontSize="xs" color="fg.muted">
            {thread.time}
          </Text>
        </HStack>
        <HStack gap="1.5" minW="0">
          {thread.unread && (
            <Box aria-label="Unread" boxSize="1.5" flexShrink={0} borderRadius="full" bg="border.accent" />
          )}
          <Text truncate fontWeight="bold">
            {thread.subject}
          </Text>
        </HStack>
        <Text truncate fontSize="xs" color="fg.muted">
          {thread.preview}
        </Text>
      </Stack>
    </RowButton>
  );
};
