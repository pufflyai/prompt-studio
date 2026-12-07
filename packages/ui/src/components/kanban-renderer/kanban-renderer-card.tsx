import { type DragEventHandler, type MouseEvent, type ReactNode, useRef } from "react";
import type { WorkspaceBadgeProps } from "@/components/primitives/workspace-badge";
import { WorkspaceBadge } from "@/components/primitives/workspace-badge";
import { HighlightedText } from "../collection-view/highlighted-text";
import { KanbanRendererAttributeBadge } from "./kanban-renderer-attribute-badge";
import type { AttributeBadge } from "./kanban-renderer-helpers";
import "./kanban-board.css";

export interface KanbanRendererCardProps {
  eyebrow?: string;
  title: string;
  /** Search text to mark in the title and eyebrow. */
  highlight?: string;
  badges?: AttributeBadge[];
  customSlots?: ReactNode[];
  workspaceBadge?: WorkspaceBadgeProps;
  isSelected?: boolean;
  draggable?: boolean;
  onBadgeChange?: (attributeId: string, value: unknown) => void;
  onDragStart?: DragEventHandler<HTMLDivElement>;
  onDragEnd?: DragEventHandler<HTMLDivElement>;
  onClick?: () => void;
}

export const KanbanRendererCard = (props: KanbanRendererCardProps) => {
  const {
    eyebrow,
    title,
    highlight = "",
    badges = [],
    customSlots = [],
    workspaceBadge,
    isSelected = false,
    draggable,
    onBadgeChange,
    onDragStart,
    onDragEnd,
    onClick,
  } = props;

  const pointerStartedOnControl = useRef(false);
  const hasBadges = badges.length > 0 || customSlots.length > 0;
  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const startedOnControl = pointerStartedOnControl.current;
    pointerStartedOnControl.current = false;
    if (event.detail > 0 && startedOnControl) return;
    if (event.defaultPrevented) return;
    if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
    onClick?.();
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: The containing BoardEntry owns activation and focus.
    // biome-ignore lint/a11y/useKeyWithClickEvents: BoardEntry handles keyboard activation and permits nested badge buttons.
    <div
      className="pstdio-kanban-card"
      data-clickable={Boolean(onClick) || undefined}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onPointerDownCapture={(event) => {
        if (!event.isPrimary) return;
        const control =
          event.target instanceof Element
            ? event.target.closest('button, a, input, textarea, select, [role="button"], [contenteditable="true"]')
            : null;
        // A control can move during a live update, making the browser target its card on release.
        pointerStartedOnControl.current = Boolean(control && event.currentTarget.contains(control));
      }}
      onPointerCancel={(event) => {
        if (event.isPrimary) pointerStartedOnControl.current = false;
      }}
      onClick={onClick ? handleClick : undefined}
      data-selected={isSelected ? "true" : undefined}
      data-testid="renderer-card"
      data-board-pan-ignore
    >
      {eyebrow || workspaceBadge ? (
        <div className="pstdio-kanban-card-meta">
          {eyebrow ? (
            <span className="pstdio-kanban-card-eyebrow">
              <HighlightedText text={eyebrow} query={highlight} />
            </span>
          ) : null}
          {workspaceBadge ? (
            <div className="pstdio-kanban-card-workspace">
              <WorkspaceBadge {...workspaceBadge} />
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="pstdio-kanban-card-title">
        <HighlightedText text={title} query={highlight} />
      </div>

      {hasBadges && (
        <div className="pstdio-kanban-card-badges">
          {badges.map((badge) => (
            <KanbanRendererAttributeBadge key={badge.attributeId} badge={badge} onChange={onBadgeChange} />
          ))}
          {customSlots}
        </div>
      )}
    </div>
  );
};
