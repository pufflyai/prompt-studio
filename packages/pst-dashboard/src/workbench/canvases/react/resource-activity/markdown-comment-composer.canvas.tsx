import { HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { ScopedPopover as Popover, Portal, Tooltip } from "@pstdio/ui";
import { MessageSquare } from "lucide-react";
import { useRef, useState } from "react";
import {
  MarkdownCommentComposer,
  type PassageCommentDraft,
} from "../../../shell/resource-activity/markdown-comment-composer";

const quote = "fuller pipeline (with listening and demand)";
const SelectionCommentExample = () => {
  const [open, setOpen] = useState(false);
  const [posted, setPosted] = useState<string>();
  const [draft, setDraft] = useState<PassageCommentDraft>(() => ({
    selection: {
      text: quote,
      start: { line: 1, column: 1 },
      end: { line: 1, column: quote.length + 1 },
      rect: new DOMRect(),
      anchor: { start: "demo-start", end: "demo-end" },
    },
    body: "",
    key: crypto.randomUUID(),
  }));
  const content = useRef<HTMLDivElement>(null);
  return (
    <Stack p="lg" gap="md" maxW="document-content">
      <Text textStyle="heading/S">Running e2e benchmarks</Text>
      <Text>
        <Text as="mark" bg="bg.accent-primary.medium" color="text.selectable.primary">
          {quote}
        </Text>
      </Text>
      <HStack layerStyle="floatingBar" w="fit-content">
        <Popover.Root
          open={open}
          onOpenChange={({ open }) => setOpen(open)}
          initialFocusEl={() => content.current?.querySelector<HTMLElement>('[role="textbox"]') ?? null}
          positioning={{ placement: "bottom-start" }}
        >
          <Tooltip content="Comment">
            <Popover.Trigger asChild>
              <IconButton size="xs" variant="ghost" aria-label="Comment">
                <MessageSquare />
              </IconButton>
            </Popover.Trigger>
          </Tooltip>
          <Portal>
            <Popover.Positioner>
              <Popover.Content ref={content} aria-label="Comment on selection" w="popover-panel" p="0" borderWidth="0">
                <MarkdownCommentComposer
                  draft={draft}
                  onChange={setDraft}
                  onPosted={() => setOpen(false)}
                  publish={({ body }) => setPosted(body)}
                />
              </Popover.Content>
            </Popover.Positioner>
          </Portal>
        </Popover.Root>
      </HStack>
      {posted && <Text>{posted}</Text>}
    </Stack>
  );
};
export default {
  title: "Product/Workbench/Activity/Markdown selection comment",
  component: SelectionCommentExample,
};
export const Compose = { render: () => <SelectionCommentExample /> };
