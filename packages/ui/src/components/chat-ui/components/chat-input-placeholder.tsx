import { Flex, Text } from "@chakra-ui/react";
import type { ReactNode } from "react";
import { PaletteShortcut } from "@/components/command-palette/palette-shortcut";

const ChatInputSuggestion = (props: { text: string }) => {
  const { text } = props;
  return (
    <Flex
      align="center"
      gap="xs"
      color="fg.subtle"
      pointerEvents="none"
      position="absolute"
      zIndex="hide"
      top="0"
      maxW="full"
    >
      {/* One line keeps the composer height; accepting shows the whole reply. */}
      <Text textStyle="document/body" truncate>
        {text}
      </Text>
      <PaletteShortcut binding="Space" />
    </Flex>
  );
};

export const ChatInputPlaceholder = (props: { placeholder?: ReactNode; suggestedReply?: string }) => {
  const { placeholder, suggestedReply } = props;
  if (suggestedReply) return <ChatInputSuggestion text={suggestedReply} />;
  if (!placeholder) return null;

  return (
    <Text
      // Match the editor's text so typing replaces the placeholder in place.
      textStyle="document/body"
      color="fg.subtle"
      pointerEvents="none"
      position="absolute"
      // Paint shortcut chips behind the caret in the editor's isolated stacking context.
      zIndex="hide"
      top="0"
    >
      {placeholder}
    </Text>
  );
};
