import { Badge, Box, HStack, Icon, Text } from "@chakra-ui/react";
import { ChevronRight } from "lucide-react";
import type { DragEvent, KeyboardEvent } from "react";
import { ResourceContextMenu } from "@/components/overlays/resource-context-menu";
import type { KanbanRendererBoardGroup, KanbanRendererBoardItem } from "./kanban-renderer-board";
import { KanbanRendererCard } from "./kanban-renderer-card";

export interface BoardEntryData {
  key: string;
  group?: KanbanRendererBoardGroup;
  item?: KanbanRendererBoardItem;
  groupKey?: string;
}
interface BoardEntryProps {
  entry: BoardEntryData;
  index: number;
  selectedItemId: string | null;
  collapsed: boolean;
  dropTarget: boolean;
  /** 0 for the column's one Tab stop, -1 for the rest. */
  tabIndex: number;
  onToggle: () => void;
  onFocus: () => void;
  onKeyboard: (event: KeyboardEvent<HTMLDivElement>, index: number) => void;
  onDragOver: (event: DragEvent<HTMLDivElement>) => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
  onDragStart: (itemId: string) => (event: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
}

// Resolve lazy properties together so the compiler caches the result by item identity.
// Reading getters throughout JSX creates new cards and actions on every drag update.
const resolveBoardItem = (item: KanbanRendererBoardItem) => ({
  cardProps: item.cardProps,
  contextMenuActions: item.contextMenuActions ?? [],
});

export const BoardEntry = (props: BoardEntryProps) => {
  const {
    entry,
    index,
    selectedItemId,
    collapsed,
    dropTarget,
    tabIndex,
    onToggle,
    onFocus,
    onKeyboard,
    onDragOver,
    onDrop,
    onDragStart,
    onDragEnd,
  } = props;
  const { item, group } = entry;
  if (group)
    return (
      <HStack
        role="button"
        tabIndex={tabIndex}
        aria-expanded={!collapsed}
        data-board-key={entry.key}
        data-board-pan-ignore
        px="xs"
        py="2xs"
        gap="2xs"
        cursor="pointer"
        borderRadius="sm"
        bg={dropTarget ? undefined : "transparent"}
        layerStyle={dropTarget ? "dropTarget" : undefined}
        _hover={dropTarget ? undefined : { bg: "bg.hover" }}
        onFocus={onFocus}
        onClick={onToggle}
        onKeyDown={(event) => {
          onKeyboard(event, index);
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.currentTarget.click();
          }
        }}
        onDragOver={onDragOver}
        onDrop={onDrop}
      >
        <Icon
          as={ChevronRight}
          boxSize="14px"
          color="fg.muted"
          transform={collapsed ? "rotate(0deg)" : "rotate(90deg)"}
        />
        <Text textStyle="label/S/medium" color="fg.muted">
          {group.label}
        </Text>
        <Badge variant="number" colorPalette="gray" size="sm">
          {group.count ?? group.items.length}
        </Badge>
      </HStack>
    );
  if (!item) return null;
  const { cardProps, contextMenuActions } = resolveBoardItem(item);
  return (
    <ResourceContextMenu actions={contextMenuActions}>
      <Box
        data-board-key={entry.key}
        tabIndex={tabIndex}
        role="button"
        aria-label={cardProps.title}
        onFocusCapture={onFocus}
        onKeyDown={(event) => {
          onKeyboard(event, index);
          if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
            event.preventDefault();
            cardProps.onClick?.();
          }
        }}
        onDragOver={onDragOver}
        onDrop={onDrop}
      >
        <KanbanRendererCard
          {...cardProps}
          isSelected={item.id === selectedItemId}
          draggable
          onDragStart={onDragStart(item.id)}
          onDragEnd={onDragEnd}
        />
      </Box>
    </ResourceContextMenu>
  );
};
