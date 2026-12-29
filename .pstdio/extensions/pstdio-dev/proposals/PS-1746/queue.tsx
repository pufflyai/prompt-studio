import { Box, Button, createListCollection, HStack, Icon, Select, Stack, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { reviewStatus, Status } from "./activity";
import type { Review } from "./types";

const reveal = (button: HTMLButtonElement | null) => button?.scrollIntoView({ block: "nearest" });

const sections = [
  { id: "pending", label: "To review" },
  { id: "rejected", label: "Rejected" },
  { id: "approved", label: "Approved" },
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
  const label = (
    <HStack flex="1" gap="xs" color="fg.muted" textStyle="label/S/medium">
      {section.id === "pending" ? <Text>{section.label}</Text> : <Status kind={section.id} />}
      <Text>{reviews.length}</Text>
    </HStack>
  );
  return (
    <Stack gap="2xs">
      {pending ? (
        <Box p="sm">{label}</Box>
      ) : (
        <Button
          size="sm"
          color="fg.muted"
          variant="ghost"
          px="sm"
          onClick={() => setExpanded(!expanded)}
          aria-expanded={expanded}
        >
          <Icon as={expanded ? ChevronDown : ChevronRight} size="xs" aria-hidden="true" />
          {label}
        </Button>
      )}
      {(pending || expanded) &&
        reviews.map((row) => (
          <Button
            key={row.pr}
            ref={row === selected ? reveal : undefined}
            variant={row === selected ? "subtle" : "ghost"}
            aria-current={row === selected ? "true" : undefined}
            disabled={disabled}
            h="auto"
            py="sm"
            px="sm"
            justifyContent="start"
            onClick={() => onSelect(row)}
          >
            <Stack textAlign="left" gap="xs" minW="0">
              <HStack gap="sm">
                <Text textStyle="label/S/regular" color="fg.muted">
                  #{row.pr}
                </Text>
                <Status kind={reviewStatus(row)} />
              </HStack>
              <Text whiteSpace="normal" textStyle="label/M/medium">
                {row.title}
              </Text>
            </Stack>
          </Button>
        ))}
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
