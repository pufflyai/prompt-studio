import { Plus } from "lucide-react";
import type { DragEvent } from "react";
import { semanticUiColor } from "@/utils/semantic-ui-color";
import { HighlightedText } from "../collection-view/highlighted-text";
import { ListRow } from "../list-row/list-row";
import type { ListRowItem } from "../list-row/list-row.types";
import { KanbanRendererAttributeBadge } from "./kanban-renderer-attribute-badge";
import type { FlattenedKanbanRendererListItem, KanbanRendererListItem } from "./kanban-renderer-list";
import "./kanban-renderer-list-row.css";

interface KanbanRendererListItemContentProps {
  item: KanbanRendererListItem;
}

const KanbanRendererListLabel = (props: KanbanRendererListItemContentProps) => {
  const { item } = props;

  if (item.isGroup) {
    return (
      <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)", minWidth: 0, maxWidth: "100%", flex: "1" }}>
        <span className="pstdio-kanban-row-group-title">{item.title}</span>
        <span className="pstdio-kanban-row-count">{item.countBadge}</span>
        {item.note && !item.onNoteClick ? <span className="pstdio-kanban-row-note">{item.note}</span> : null}
      </div>
    );
  }

  return (
    <span className="pstdio-kanban-row-heading">
      {item.eyebrow ? (
        <span className="pstdio-kanban-row-eyebrow" data-testid="list-row-eyebrow">
          <HighlightedText text={item.eyebrow} query={item.highlight ?? ""} />
        </span>
      ) : null}
      <span className="pstdio-kanban-row-title">
        <HighlightedText text={item.title} query={item.highlight ?? ""} />
      </span>
    </span>
  );
};

const KanbanRendererListBadges = (props: KanbanRendererListItemContentProps) => {
  const { item } = props;

  return (
    <div className="pstdio-row" style={{ gap: "var(--pstdio-space-md)", flexShrink: "0" }}>
      <span className="pstdio-kanban-row-badges">
        {item.badges?.map((badge) => (
          <KanbanRendererAttributeBadge key={badge.attributeId} badge={badge} onChange={item.onBadgeChange} />
        ))}
        {item.customSlots}
      </span>
    </div>
  );
};

// ListRow only reserves end space when endContent is set, so rows without badges pass null.
const hasEndContent = (item: KanbanRendererListItem) =>
  (item.badges?.length ?? 0) > 0 || (item.customSlots?.length ?? 0) > 0;

const buildListRowItem = (item: KanbanRendererListItem, hasChildren: boolean): ListRowItem => ({
  id: item.id,
  label: <KanbanRendererListLabel item={item} />,
  icon: item.statusIcon ? (
    <span
      className="pstdio-kanban-row-status"
      data-testid={item.isGroup ? "list-status-icon" : "row-status-icon"}
      style={{
        color:
          semanticUiColor(item.statusColor) ??
          (item.isGroup || item.statusColorPalette
            ? `var(--pstdio-tag-${item.statusColorPalette ?? item.countColorPalette ?? "gray"}, var(--ui-muted-foreground))`
            : "var(--ui-muted-foreground)"),
      }}
    >
      <item.statusIcon size={16} />
    </span>
  ) : undefined,
  actions: [
    ...(item.note && item.onNoteClick
      ? [
          {
            id: "details",
            label: `${item.title}: ${item.note}`,
            icon: <span className="pstdio-kanban-row-action-note">{item.note}</span>,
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
  onDraggedItemChange: (itemId: string | null) => void;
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
  const canDropHere = Boolean(item.onDropRow) && item.id !== draggedItemId;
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
    onDraggedItemChange(item.id);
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
    // biome-ignore lint/a11y/noStaticElementInteractions: The wrapper tracks pointer dragging. ListRow owns keyboard access.
    <div
      className="pstdio-kanban-list-row"
      data-group={isGroup || undefined}
      data-drop-target={isDropTarget ? "true" : undefined}
      draggable={item.draggable}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragLeave={item.onDropRow ? handleDragLeave : undefined}
      onDragEnd={handleDragEnd}
      onDrop={handleDrop}
    >
      <ListRow
        {...rowItem}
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
    </div>
  );
};
