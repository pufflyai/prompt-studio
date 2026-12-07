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
  onToggle: () => void;
  onFocus: () => void;
  onKeyboard: (event: KeyboardEvent<HTMLElement>, index: number) => void;
  onDragOver: (event: DragEvent<HTMLElement>) => void;
  onDrop: (event: DragEvent<HTMLElement>) => void;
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
      <button
        type="button"
        aria-expanded={!collapsed}
        data-board-key={entry.key}
        data-board-pan-ignore
        className="pstdio-kanban-group-header"
        data-drop-target={dropTarget || undefined}
        onFocus={onFocus}
        onClick={onToggle}
        onKeyDown={(event) => onKeyboard(event, index)}
        onDragOver={onDragOver}
        onDrop={onDrop}
      >
        <ChevronRight size={14} className="pstdio-kanban-group-chevron" aria-hidden />
        <span className="pstdio-kanban-group-label">{group.label}</span>
        <span className="pstdio-kanban-count">{group.count ?? group.items.length}</span>
      </button>
    );
  if (!item) return null;
  const { cardProps, contextMenuActions } = resolveBoardItem(item);
  return (
    <ResourceContextMenu actions={contextMenuActions}>
      {/* biome-ignore lint/a11y/useSemanticElements: Cards contain interactive badges and handle keyboard activation on this container. */}
      <div
        data-board-key={entry.key}
        tabIndex={0}
        role="button"
        aria-label={cardProps.title}
        className="pstdio-kanban-card-trigger"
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
      </div>
    </ResourceContextMenu>
  );
};
