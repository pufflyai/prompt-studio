import { createListCollection, HStack, Icon, Select, Stack, Text } from "@chakra-ui/react";
import { Chip, ListRow, ScrollArea } from "@pstdio/ui";
import { useState } from "react";
import { reviewStatus, Status, states } from "./activity";
import type { Review } from "./types";

const reveal = (button: HTMLElement | null) => button?.scrollIntoView({ block: "nearest" });

const sections = [
  { id: "pending", label: "To review" },
  { id: "changes-requested", label: "Changes requested" },
  { id: "rejected", label: "Rejected" },
  { id: "approved", label: "Approved" },
  { id: "implemented", label: "Implemented" },
] as const;
export const groupOf = (review: Review) => review.decision?.status ?? "pending";

interface QueueProps {
  reviews: Review[];
  selected?: Review;
  disabled: boolean;
  onSelect: (review: Review) => void;
}

const QueueGroup = (props: QueueProps & { section: (typeof sections)[number] }) => {
  const { reviews, selected, disabled, onSelect, section } = props;
  const [expanded, setExpanded] = useState(false);
  const pending = section.id === "pending";
  const count = <Chip>{reviews.length}</Chip>;
  return (
    <Stack gap="2xs">
      {section.id === "pending" ? (
        <HStack p="sm" justify="space-between">
          <Text textStyle="label/S/medium" color="fg.muted">
            {section.label}
          </Text>
          {count}
        </HStack>
      ) : (
        <ListRow
          role="button"
          label={section.label}
          icon={<Icon as={states[section.id].icon} />}
          iconColor={states[section.id].color}
          endContent={count}
          isContainer
          showExpandToggle
          isExpanded={expanded}
          onToggleExpand={() => setExpanded(!expanded)}
        />
      )}
      {(pending || expanded) &&
        reviews.map((row) => {
          const { icon, label, color } = states[reviewStatus(row)];
          return (
            <ListRow
              role="button"
              key={row.pr}
              ref={row === selected ? reveal : undefined}
              aria-label={`#${row.pr} ${label} ${row.title}`}
              aria-current={row === selected ? "true" : undefined}
              isSelected={row === selected}
              disabled={disabled}
              icon={<Icon as={icon} />}
              iconColor={color}
              label={
                <Text textStyle="label/M/medium" overflowWrap="anywhere">
                  {row.title}
                </Text>
              }
              description={`#${row.pr} · ${label}`}
              onActivate={() => onSelect(row)}
            />
          );
        })}
    </Stack>
  );
};

export const Queue = (props: QueueProps) => {
  const { reviews, selected, disabled, onSelect } = props;
  const groups = sections.map((section) => ({ section, rows: reviews.filter((r) => groupOf(r) === section.id) }));
  const collection = createListCollection({
    items: groups.flatMap(({ section, rows }) =>
      rows.map((row) => ({
        value: row.fingerprint,
        label: `#${row.pr} · ${row.title}`,
        section: section.label,
        row,
      })),
    ),
    groupBy: (item) => item.section,
  });
  return (
    <>
      <ScrollArea hideBelow="md" w="64" flexShrink={0} borderRightWidth="1px" borderColor="border.subtle">
        <Stack p="xs" gap="xs">
          {groups.map(({ section, rows }) => (
            <QueueGroup key={section.id} {...props} section={section} reviews={rows} />
          ))}
        </Stack>
      </ScrollArea>
      <Select.Root
        hideFrom="md"
        collection={collection}
        disabled={disabled}
        value={selected ? [selected.fingerprint] : []}
        onValueChange={(event) => {
          if (event.items[0]) onSelect(event.items[0].row);
        }}
        size="sm"
        px="md"
        pt="sm"
      >
        <Select.Control>
          <Select.Trigger aria-label="Choose review">
            <Select.ValueText placeholder="Browse reviews" />
          </Select.Trigger>
          <Select.IndicatorGroup>
            <Select.Indicator />
          </Select.IndicatorGroup>
        </Select.Control>
        <Select.Positioner>
          <Select.Content>
            <ScrollArea maxH="xs">
              {collection.group().map(([group, items]) => (
                <Select.ItemGroup key={group}>
                  <Select.ItemGroupLabel>
                    {group} ({items.length})
                  </Select.ItemGroupLabel>
                  {items.map((item) => (
                    <Select.Item item={item} key={item.value}>
                      <Select.ItemText>{item.label}</Select.ItemText>
                      <Status kind={reviewStatus(item.row)} />
                      <Select.ItemIndicator />
                    </Select.Item>
                  ))}
                </Select.ItemGroup>
              ))}
            </ScrollArea>
          </Select.Content>
        </Select.Positioner>
      </Select.Root>
    </>
  );
};
