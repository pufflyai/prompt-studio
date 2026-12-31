import { HStack, Stack, Text } from "@chakra-ui/react";
import { TagSwatch } from "@pstdio/ui";
import { categoryLabels } from "./category-labels";
import { MemoryCard, MemoryList } from "./memory-card";
import { type MemoryDisplay, memorySections } from "./memory-display";
import type { PanelMemory } from "./memory-settings";
import type { Translate } from "./shared";

type Entry = PanelMemory["entries"][number];
interface Props {
  memory: PanelMemory;
  display: MemoryDisplay;
  locale?: string;
  t: Translate;
  begin(entry: Entry, remove?: boolean): void;
}

export function MemoryGroups({ memory, display, locale, t, begin }: Props) {
  const days = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const sections = memorySections(memory.categories, memory.entries, display, days);
  const labels = categoryLabels(t, memory.categories);
  const categories = new Map(memory.categories.map((row) => [row.id, row]));
  const showCategory = display.group !== "category" && display.subgroup !== "category";
  const heading = (key: string, count: number, sub = false) => {
    const by = sub ? display.subgroup : display.group;
    const category = by === "category" ? categories.get(key) : undefined;
    return (
      <HStack gap="xs" {...(sub && { color: "fg.muted", px: "xs", py: "2xs", bg: "bg.subtle" })}>
        {category && <TagSwatch color={category.color} icon={category.icon} />}
        <Text as={sub ? "h4" : "h3"} textStyle={sub ? "label/S/medium" : "label/M/medium"} overflowWrap="anywhere">
          {category ? labels.get(key) : key || t("agents.unknownAdded", "Date added unknown")}
        </Text>
        <Text color="fg.muted" marginStart={category ? undefined : "auto"} textStyle="label/S/regular">
          {count}
        </Text>
      </HStack>
    );
  };
  const cards = (entries: Entry[]) =>
    entries.map((entry) => (
      <MemoryCard
        key={entry.entryId}
        categoryLabel={showCategory ? labels.get(entry.category ?? "general") : undefined}
        content={entry.content}
        createdAt={entry.createdAt}
        editedAt={entry.editedAt}
        dateTime={dateTime}
        t={t}
        onEdit={() => begin(entry)}
        onDelete={() => begin(entry, true)}
      />
    ));
  return sections.map((group) => (
    <Stack key={group.key} as="section" gap="xs">
      {display.group !== "none" && heading(group.key, group.entries.length)}
      <MemoryList>
        {group.children.length
          ? group.children.map((child) => (
              <Stack
                key={child.key}
                gap="0"
                css={{ "& > * + *": { borderTopWidth: "1px", borderColor: "border.subtle" } }}
              >
                {heading(child.key, child.entries.length, true)}
                {cards(child.entries)}
              </Stack>
            ))
          : cards(group.entries)}
      </MemoryList>
    </Stack>
  ));
}
