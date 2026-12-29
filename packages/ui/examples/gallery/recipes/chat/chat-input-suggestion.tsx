import { Box, Stack, Text } from "@chakra-ui/react";
import { ChatInput } from "@/components/chat-ui/components/chat-input";
import { createSerializedPromptState } from "@/components/chat-ui/utils/editor-state";

const empty = createSerializedPromptState("");

/** Space in the empty input fills in the suggestion. Typing anything else replaces it. */
export const ChatInputSuggestionExamples = () => (
  <Stack gap="lg" w="32rem" maxW="full">
    <Box role="group" aria-label="Suggested reply">
      <Text textStyle="label/S/regular" color="fg.muted" mb="xs">
        Suggested reply
      </Text>
      <ChatInput
        defaultState={empty}
        placeholder="Reply to the agent"
        suggestedReply="Yes, open the pull request."
        onSubmit={() => {}}
      />
    </Box>
    <Box role="group" aria-label="Long suggestion">
      <Text textStyle="label/S/regular" color="fg.muted" mb="xs">
        Long suggestion
      </Text>
      <ChatInput
        defaultState={empty}
        placeholder="Reply to the agent"
        suggestedReply="Go with the second option, keep the current file names, and run the full test suite before you open the pull request."
        onSubmit={() => {}}
      />
    </Box>
    <Box role="group" aria-label="While the agent works">
      <Text textStyle="label/S/regular" color="fg.muted" mb="xs">
        While the agent works
      </Text>
      <ChatInput
        defaultState={empty}
        placeholder="Reply to the agent"
        suggestedReply="Yes, open the pull request."
        streaming
        onInterrupt={() => {}}
      />
    </Box>
  </Stack>
);
