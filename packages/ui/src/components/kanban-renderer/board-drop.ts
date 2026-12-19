import type { DragEvent } from "react";
import type { KanbanRendererBoardGroup } from "./kanban-renderer-board";
import type { BoardEntryData } from "./kanban-renderer-board-entry";

// Read the same target for hover and release, including the space between cards.
export const boardDropTarget = (event: DragEvent<HTMLDivElement>) => {
  const entry = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-board-entry]") : null;
  return { targetGroupKey: entry?.dataset.groupKey, beforeItemId: entry?.dataset.itemId };
};

export type BoardDropTarget = { cell: string } & ReturnType<typeof boardDropTarget>;

export const columnDropFeedback = (target: BoardDropTarget | undefined, cell: string) => {
  const active = target?.cell === cell ? target : undefined;
  const kind = active && (active.targetGroupKey === undefined ? "column" : "group");
  return { active, kind };
};

// Headers and cards are independently virtualized. Join the visible edges without
// resizing measured entries or assuming the group header is still on screen.
export const groupDropFeedback = (
  active: KanbanRendererBoardGroup | undefined,
  entry: BoardEntryData,
  next?: BoardEntryData,
) => {
  if (!active || active.key !== (entry.group?.key ?? entry.groupKey)) return;
  return {
    "data-drop-group": "true",
    "data-drop-first": Boolean(entry.group),
    "data-drop-last": next?.groupKey !== active.key,
  };
};
