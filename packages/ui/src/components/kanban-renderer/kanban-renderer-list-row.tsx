import { Box, chakra, HStack, Icon, Text } from "@chakra-ui/react";
import { Plus } from "lucide-react";
import type { DragEvent } from "react";
import { HighlightedText } from "../collection-view/highlighted-text";
import { ListRow } from "../list-row/list-row";
import type { ListRowItem } from "../list-row/list-row.types";
import { carryNativeDrag } from "../primitives/drag-motion";
import { nativeReorderMotion } from "../primitives/reorder-motion";
import { Tooltip } from "../primitives/tooltip";
import type { FlattenedKanbanRendererListItem, KanbanRendererListItem } from "./kanban-renderer-list";

import { KanbanRendererListBadges } from "./kanban-renderer-list-badges";

interface KanbanRendererListItemContentProps {
  item: KanbanRendererListItem;
}

const KanbanRendererListLabel = (props: KanbanRendererListItemContentProps) => {
  const { item } = props;

  if (item.isGroup) {
    return (
      <HStack gap="xs" minW="0" maxW="full" flex="1">
        <Text textStyle="label/S/medium" minW="0" truncate>
          {item.title}
        </Text>
        <Text textStyle="label/XS" color="fg.muted" flexShrink={0}>
          {item.countBadge}
        </Text>
        {item.note && !item.onNoteClick ? (
          <Text textStyle="label/XS" color="fg.muted" truncate>
            {item.note}
          </Text>
        ) : null}
      </HStack>
    );
  }

  const weight = item.emphasized ? "semibold" : undefined;
  return (
    <HStack gap="compact" minW="0" maxW="full" flex="1">
      {item.lead ? (
        <Text
          textStyle="paragraph/S/regular"
          w={item.lead.width ? `${item.lead.width}px` : undefined}
          maxW="40%"
          flexShrink={0}
          fontWeight={weight}
          truncate
        >
          <HighlightedText text={item.lead.text} query={item.highlight ?? ""} />
        </Text>
      ) : null}
      {item.eyebrow && !item.lead ? (
        <Text
          data-testid="list-row-eyebrow"
          minW="0"
          maxW="50%"
          flexShrink={0}
          textStyle="mono/XS"
          color="fg.muted"
          truncate
        >
          <HighlightedText text={item.eyebrow} query={item.highlight ?? ""} />
        </Text>
      ) : null}
      <Text textStyle="paragraph/S/regular" minW="0" truncate>
        <chakra.span fontWeight={weight}>
          <HighlightedText text={item.title} query={item.highlight ?? ""} />
        </chakra.span>
        {item.summary ? (
          <chakra.span color="fg.muted" ms="xs">
            {item.summary}
          </chakra.span>
        ) : null}
      </Text>
    </HStack>
  );
};

// The status label names the row's state, so it is also the icon's tooltip.
const KanbanRendererListStatusIcon = (props: KanbanRendererListItemContentProps) => {
  const { item } = props;
  return (
    <Tooltip content={item.statusLabel} disabled={!item.statusLabel}>
      <Icon
        data-testid={item.isGroup ? "list-status-icon" : "row-status-icon"}
        as={item.statusIcon}
        role={item.statusLabel ? "img" : undefined}
        aria-label={item.statusLabel}
        aria-hidden={!item.statusLabel}
        boxSize="1rem"
        colorPalette={item.statusColorPalette ?? item.countColorPalette ?? "gray"}
        color={item.statusColor ?? (item.isGroup || item.statusColorPalette ? "colorPalette.solid" : "fg.muted")}
      />
    </Tooltip>
  );
};

// ListRow only reserves end space when endContent is set, so rows without badges pass null.
const hasEndContent = (item: KanbanRendererListItem) =>
  (item.badges?.length ?? 0) > 0 || (item.customSlots?.length ?? 0) > 0;

const buildListRowItem = (item: KanbanRendererListItem, hasChildren: boolean): ListRowItem => ({
  id: item.id,
  label: <KanbanRendererListLabel item={item} />,
  icon: item.statusIcon ? <KanbanRendererListStatusIcon item={item} /> : undefined,
  actions: [
    ...(item.note && item.onNoteClick
      ? [
          {
            id: "details",
            label: `${item.title}: ${item.note}`,
            icon: (
              <Text textStyle="label/XS" whiteSpace="nowrap" px="xs">
                {item.note}
              </Text>
            ),
            onAction: item.onNoteClick,
          },
        ]
      : []),
    ...(item.onCreate
      ? [{ id: "create", label: `Add to ${item.title}`, icon: <Plus />, onAction: item.onCreate }]
      : []),
  ],
  actionsVisibility: "always",
  endContent: hasEndContent(item) ? <KanbanRendererListBadges item={item} /> : null,
  isContainer: hasChildren,
  contextMenuItems: item.contextMenuActions?.map((action) => ({
    id: action.key,
    label: action.label,
    icon: action.icon ?? undefined,
    disabled: action.isDisabled,
    separatorBefore: action.separatorBefore,
    ...(action.actionLayout && { actionLayout: action.actionLayout }),
    endContent: action.endContent,
    runOnSelect: Boolean(action.onSelect),
    onAction: () => {
      action.onSelect?.();
      void action.onClick?.();
    },
  })),
});

interface KanbanRendererListRowProps {
  row: FlattenedKanbanRendererListItem;
  isExpanded: boolean;
  selectedItemId: string | null;
  activeDropTargetId: string | null;
  draggedItemId: string | null;
  /** False when dropping the dragged row here would change nothing. */
  acceptsDrop?: boolean;
  offset?: number;
  groupDrop?: { first: boolean; last: boolean };
  onDraggedItemChange: (item: { id: string; height: number } | null) => void;
  onDropTargetChange: (itemId: string | null) => void;
  onExpandedChange: (rowId: string, isExpanded: boolean) => void;
  onItemClick?: (item: KanbanRendererListItem) => void;
}

export const KanbanRendererListRow = (props: KanbanRendererListRowProps) => {
  const {
    row,
    isExpanded,
    selectedItemId,
    activeDropTargetId,
    draggedItemId,
    onDraggedItemChange,
    onDropTargetChange,
    onItemClick,
    onExpandedChange,
  } = props;
  const { item, isGroup, canExpand } = row;
  const isSelected = item.id === selectedItemId;
  const canDropHere = Boolean(item.onDropRow) && item.id !== draggedItemId && props.acceptsDrop !== false;
  const isDropTarget = canDropHere && item.id === activeDropTargetId;
  const rowItem = buildListRowItem(item, canExpand);
  const toggleExpanded = () => onExpandedChange(row.id, !isExpanded);

  const handleActivate = () => {
    if (canExpand && item.expandOnClick !== false) {
      toggleExpanded();
      return;
    }
    if (isGroup) return;
    item.onClick?.();
    onItemClick?.(item);
  };

  const handleDragStart = (event: DragEvent<HTMLDivElement>) => {
    if (!item.draggable) return;
    event.stopPropagation();
    event.dataTransfer.setData("text/plain", item.id);
    event.dataTransfer.effectAllowed = "move";
    const source = event.currentTarget;
    carryNativeDrag({
      dataTransfer: event.dataTransfer,
      clientX: event.clientX,
      clientY: event.clientY,
      source,
      axis: "y",
      id: item.id,
      list: source.closest("[data-kanban-list]"),
    });
    onDraggedItemChange({ id: item.id, height: source.offsetHeight });
    onDropTargetChange(null);
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!canDropHere) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = "move";
    onDropTargetChange(item.id);
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (event.currentTarget.contains(event.relatedTarget as Node)) return;
    onDropTargetChange(null);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    if (!canDropHere || !item.onDropRow) return;
    event.preventDefault();
    event.stopPropagation();
    onDropTargetChange(null);
    onDraggedItemChange(null);
    const draggedId = event.dataTransfer.getData("text/plain");
    if (!draggedId || draggedId === item.id) return;
    item.onDropRow(draggedId);
  };

  const handleDragEnd = () => {
    onDropTargetChange(null);
    onDraggedItemChange(null);
  };

  return (
    <Box
      data-kanban-list-row=""
      data-drop-target={isDropTarget ? "true" : undefined}
      position="relative"
      data-drop-group={props.groupDrop ? "" : undefined}
      data-drop-first={props.groupDrop?.first || undefined}
      data-drop-last={props.groupDrop?.last || undefined}
      layerStyle={props.groupDrop || (isDropTarget && isGroup) ? "dropTarget" : undefined}
      draggable={item.draggable}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragLeave={item.onDropRow ? handleDragLeave : undefined}
      onDragEnd={handleDragEnd}
      onDrop={handleDrop}
    >
      <ListRow
        {...rowItem}
        data-reorder-item={item.id}
        borderBottomWidth="1px"
        borderBottomColor="border.subtle"
        {...nativeReorderMotion(props.offset ?? 0, item.id === draggedItemId, props.offset !== undefined)}
        aria-label={isGroup ? undefined : item.title}
        // Group headers sit flush in the list like resource rows: same density as compact, no rounded corners.
        variant={isGroup ? "full-width" : "collection"}
        depth={row.depth}
        isSelected={isSelected}
        isExpanded={isExpanded}
        showExpandToggle={canExpand}
        showContextMenuTrigger={false}
        expandOnClick={item.expandOnClick}
        onActivate={handleActivate}
        onToggleExpand={toggleExpanded}
      />
    </Box>
  );
};
