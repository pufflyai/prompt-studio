import { IconButton as ActionIconButton, Button, HStack } from "@chakra-ui/react";
import { SearchableMenu } from "@pstdio/ui";
import { Pencil, Trash2 } from "lucide-react";
import type { Chapter, Rule } from "./model";
import type { useAuthoring } from "./use-authoring";
export function RuleTools({
  rule,
  chapters,
  state,
}: {
  rule: Rule;
  chapters: Chapter[];
  state: ReturnType<typeof useAuthoring>;
}) {
  return (
    <HStack ml="auto" gap="2xs" flexShrink="0">
      <SearchableMenu
        lazyMount
        trigger={
          <Button size="xs" variant="ghost">
            Move
          </Button>
        }
        items={chapters
          .filter(
            (item) =>
              item.id !== rule.chapter && item.group === chapters.find((entry) => entry.id === rule.chapter)?.group,
          )
          .map((item) => ({ id: String(item.id), label: item.title, onSelect: () => state.move(rule, item.id) }))}
        searchPlaceholder="Choose chapter…"
        emptyState="Add another chapter first"
      />
      <ActionIconButton aria-label="Edit rule" size="xs" variant="ghost" onClick={() => state.edit(rule)}>
        <Pencil />
      </ActionIconButton>
      <ActionIconButton
        aria-label="Propose removal"
        size="xs"
        variant="ghost"
        colorPalette="red"
        onClick={() => state.setRemoving(rule)}
      >
        <Trash2 />
      </ActionIconButton>
    </HStack>
  );
}
