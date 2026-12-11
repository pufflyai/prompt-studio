import { Box, Editable, HStack, Stack, Text } from "@chakra-ui/react";
import { AlertMessage, IconPicker, optionIcons, ScrollArea } from "@pstdio/ui";
import { MarkdownEditor } from "@pstdio/ui/rich-text";
import type { ReactNode } from "react";
import { ExampleIcon } from "../icon";
import type { ScribbleBook } from "./scribble-data";

const titleType = {
  fontFamily: "display",
  fontSize: { base: "4xl", md: "6xl" },
  fontWeight: "medium",
  lineHeight: "1.13",
  letterSpacing: "tighter",
} as const;

interface ScribbleEditorProps {
  id: string;
  title: string;
  icon: string;
  book: ScribbleBook;
  content: string;
  action?: ReactNode;
  footer?: ReactNode;
  onLink?: (id: string) => void;
  error?: string;
  disabled?: boolean;
  onTitleChange(title: string): void;
  onIconChange(icon: string): void;
  onContentChange(content: string): void;
}

export const ScribbleEditor = (props: ScribbleEditorProps) => {
  const {
    id,
    title,
    icon,
    book,
    content,
    action,
    error,
    disabled,
    onTitleChange,
    onIconChange,
    onContentChange,
    footer,
    onLink,
  } = props;
  return (
    <ScrollArea h="full" bg="bg">
      <Stack
        as="article"
        onClickCapture={(event) => {
          const link = (event.target as HTMLElement).closest("a[href]");
          const href = link?.getAttribute("href");
          if (!onLink || !href?.startsWith("#note/")) return;
          event.preventDefault();
          event.stopPropagation();
          onLink(href.slice(6));
        }}
        maxW="3xl"
        mx="auto"
        p={{ base: "lg", md: "14" }}
        gap="0"
      >
        <HStack
          gap="xs"
          pb="comfortable"
          mb="lg"
          borderBottomWidth="1px"
          borderColor="border.subtle"
          color="fg.muted"
          fontFamily="heading"
        >
          <ExampleIcon name="BookOpen" size={15} />
          <Text flex="1" fontSize="xs" letterSpacing="wider" textTransform="uppercase">
            {book} notebook
          </Text>
          <IconPicker
            value={icon}
            disabled={disabled}
            options={optionIcons.filter((option) => option.value !== null)}
            aria-label="Change note icon"
            onChange={(icon) => {
              if (icon) onIconChange(icon);
            }}
          />
          {action}
        </HStack>
        <Editable.Root
          key={title}
          defaultValue={title}
          activationMode="click"
          disabled={disabled}
          mb="md"
          onValueCommit={({ value }) => onTitleChange(value)}
        >
          <Editable.Preview aria-label="Rename note" p="0" {...titleType} />
          <Editable.Input aria-label="Note title" h="auto" p="0" {...titleType} />
        </Editable.Root>
        {error ? <AlertMessage status="error" title={error} /> : null}
        {/* The editor sets its text from the body font and its links from blue; the notebook page
            rebinds both to the theme's serif display font and accent, as in the UI Core showcase. */}
        <Box
          css={{
            "--chakra-fonts-body": "var(--chakra-fonts-display)",
            "--chakra-colors-blue-600": "var(--chakra-colors-border-accent)",
          }}
        >
          <MarkdownEditor
            ariaLabel={`Edit ${title}`}
            key={id}
            defaultState={content}
            fullWidth
            isEditable={!disabled}
            padding="0"
            scrollable={false}
            onChange={onContentChange}
          />
        </Box>
        {footer}
      </Stack>
    </ScrollArea>
  );
};
