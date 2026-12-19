import { Box, HStack, Icon, Text } from "@chakra-ui/react";
import { Check } from "lucide-react";
import { type RefObject, useEffect } from "react";
import type { PaletteEntry } from "@/components/command-palette/palette";
import { ListRow } from "@/components/list-row/list-row";
import type { ListRowItem } from "@/components/list-row/list-row.types";
import { useVirtualizer } from "@/utils/use-virtualizer";

type PaletteRow<T extends PaletteEntry> =
  | { type: "group"; id: string; label: string }
  | { type: "entry"; id: string; entry: T; entryIndex: number };

export const PaletteGroupLabel = ({ label }: { label: string }) => (
  <Text textStyle="label/XS/medium" color="fg.muted" px="sm" pt="xs" pb="2xs">
    {label}
  </Text>
);

const GROUP_ROW_HEIGHT = 24;
const ENTRY_ROW_HEIGHT = 40;
const INITIAL_VIEWPORT_HEIGHT = 384;

const buildEntryItem = (entry: PaletteEntry): ListRowItem => ({
  id: entry.id,
  label: entry.label,
  description: entry.description ?? entry.secondaryLabel,
  icon: entry.icon,
  endContent:
    entry.endContent ??
    (entry.shortcut || entry.isSelected ? (
      <HStack gap="2">
        {entry.shortcut}
        {entry.isSelected ? <Icon as={Check} boxSize="14px" color="fg.muted" /> : null}
      </HStack>
    ) : undefined),
  onActivate: entry.onActivate,
});

const buildRows = <T extends PaletteEntry>(entries: T[]) => {
  const rows: PaletteRow<T>[] = [];

  entries.forEach((entry, index) => {
    const previousEntry = entries[index - 1];
    if (entry.group && entry.group !== previousEntry?.group) {
      rows.push({ type: "group", id: `group:${entry.group}:${entry.id}`, label: entry.group });
    }

    rows.push({ type: "entry", id: entry.id, entry, entryIndex: index });
  });

  return rows;
};

const getActiveRowIndex = <T extends PaletteEntry>(rows: PaletteRow<T>[], activeIndex: number) =>
  rows.findIndex((row) => row.type === "entry" && row.entryIndex === activeIndex);

interface PaletteListProps<T extends PaletteEntry> {
  entries: T[];
  activeIndex: number;
  emptyLabel: string;
  onHover: (index: number) => void;
  scrollRef: RefObject<HTMLDivElement | null>;
}

export const PaletteList = <T extends PaletteEntry>(props: PaletteListProps<T>) => {
  const { entries, activeIndex, emptyLabel, onHover, scrollRef } = props;
  const rows = buildRows(entries);
  const activeRowIndex = getActiveRowIndex(rows, activeIndex);
  const { virtualizer, virtualItems, totalSize } = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => (rows[index]?.type === "group" ? GROUP_ROW_HEIGHT : ENTRY_ROW_HEIGHT),
    getItemKey: (index) => rows[index]?.id ?? index,
    initialRect: { width: 0, height: INITIAL_VIEWPORT_HEIGHT },
    overscan: 6,
  });

  useEffect(() => {
    if (activeRowIndex < 0) return;

    virtualizer.scrollToIndex(activeRowIndex, { align: "auto", behavior: "auto" });
  }, [activeRowIndex, virtualizer]);

  if (entries.length === 0) {
    return (
      <Text textStyle="paragraph/S/regular" color="fg.muted" px="sm" py="md">
        {emptyLabel}
      </Text>
    );
  }

  return (
    <Box role="listbox" position="relative" width="100%" style={{ height: totalSize }}>
      {virtualItems.map((virtualRow) => {
        const row = rows[virtualRow.index];
        if (!row) return null;

        return (
          <Box
            key={virtualRow.key}
            data-index={virtualRow.index}
            ref={virtualizer.measureElement}
            position="absolute"
            left="0"
            width="100%"
            style={{ top: virtualRow.start }}
          >
            {row.type === "group" ? (
              <PaletteGroupLabel label={row.label} />
            ) : (
              <ListRow
                variant="full-width"
                {...buildEntryItem(row.entry)}
                isSelected={row.entryIndex === activeIndex}
                tabIndex={-1}
                onPointerMove={() => onHover(row.entryIndex)}
              />
            )}
          </Box>
        );
      })}
    </Box>
  );
};
