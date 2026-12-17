import type { ViewSort } from "@pstdio/sdk/extensions";
import { emptyGroupKey } from "../collection-view/collection-view-grouping";
import { buildKanbanMove } from "./kanban-move";
import type { KanbanRendererProps } from "./kanban-renderer";
import { runKanbanAction } from "./kanban-renderer-action";
import { applyBoardMoveItem, applyBoardMoveToGroup } from "./kanban-renderer-board-move";
import type { AttributeDescriptor, KanbanRendererRow, KanbanRendererSettings } from "./types";
export const kanbanMoveHandlers = <TRow extends KanbanRendererRow>(
  input: Pick<KanbanRendererProps<TRow>, "onMove" | "onActionError" | "onAttributeChange" | "onReorder"> & {
    attributes: AttributeDescriptor[];
    settings: KanbanRendererSettings;
    sorts: ViewSort[];
  },
) => {
  const { settings, sorts, onMove, onActionError, onAttributeChange, onReorder } = input;
  // Only enum options disambiguate an empty bucket from literal text such as "No team".
  const destination = (fieldId: string, key: string) => {
    const field = input.attributes.find((attribute) => attribute.id === fieldId);
    return field?.type.kind === "enum" && key === emptyGroupKey(field) ? "" : key;
  };
  const handleBoardMoveItem = async (
    rowId: string,
    columnKey: string,
    context?: { targetLane?: string; beforeItemId?: string; targetGroupKey?: string },
  ) => {
    const targetColumnId = destination(settings.columnGrouping, columnKey);
    const targetGroupKey =
      context?.targetGroupKey === undefined ? undefined : destination(settings.rowGrouping, context.targetGroupKey);
    await runKanbanAction(
      "Move row",
      () =>
        onMove
          ? onMove(
              buildKanbanMove({
                rowId,
                ...settings,
                sorts,
                targetColumnId,
                targetLane: context?.targetLane,
                targetGroupKey,
                beforeRowId: context?.beforeItemId,
              }),
            )
          : applyBoardMoveItem({
              settings,
              sorts,
              rowId,
              targetColumnId,
              targetLane: context?.targetLane,
              targetGroupKey,
              beforeItemId: context?.beforeItemId,
              onAttributeChange,
              onReorder,
            }),
      onActionError,
    );
  };

  const handleBoardMoveToGroup = async (rowId: string, groupKey: string, context?: { beforeItemId?: string }) => {
    const targetGroupKey = destination(settings.rowGrouping, groupKey);
    await runKanbanAction(
      "Move row",
      () =>
        onMove
          ? onMove(
              buildKanbanMove({
                rowId,
                rowGrouping: settings.rowGrouping,
                sorts,
                targetGroupKey,
                beforeRowId: context?.beforeItemId,
              }),
            )
          : applyBoardMoveToGroup({
              settings,
              sorts,
              rowId,
              targetGroupKey,
              beforeItemId: context?.beforeItemId,
              onAttributeChange,
              onReorder,
            }),
      onActionError,
    );
  };

  return { handleBoardMoveItem, handleBoardMoveToGroup };
};
