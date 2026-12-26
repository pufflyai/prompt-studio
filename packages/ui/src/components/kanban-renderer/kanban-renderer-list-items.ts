import type { KanbanRendererMove, ViewSort } from "@pstdio/sdk/extensions";
import type { ResourceContextAction } from "@/components/overlays/resource-context-menu";
import { getIconComponent } from "@/components/primitives/icon-options";
import { withTitleField } from "../collection-view/collection-view-fields";
import { sortRowsByView } from "../collection-view/collection-view-sort";
import { buildKanbanMove } from "./kanban-move";
import { type KanbanActionErrorHandler, runKanbanAction } from "./kanban-renderer-action";
import type { KanbanRendererColumnGroup } from "./kanban-renderer-grouping";
import {
  collectDisplayBadges,
  collectDisplayCustomSlots,
  collectRowText,
  findEnumOption,
  resolveListDropTargetColumnKey,
} from "./kanban-renderer-helpers";
import type { KanbanRendererListItem } from "./kanban-renderer-list";
import type { AttributeDescriptor, KanbanRendererRow, KanbanRendererSettings } from "./types";
import { findAttribute, NO_GROUPING } from "./types";

interface BuildKanbanRendererListItemsInput<TRow extends KanbanRendererRow> {
  presorted?: boolean;
  hasPageGroupCounts?: boolean;
  settings: KanbanRendererSettings;
  sorts: ViewSort[];
  /** The view's search text, marked in each row title. */
  search: string;
  visibleRows: TRow[];
  grouped: KanbanRendererColumnGroup[];
  attributes: AttributeDescriptor[];
  onRowClick?: (row: TRow) => void;
  onActionError?: KanbanActionErrorHandler;
  onAttributeChange?: (rowId: string, attributeId: string, value: unknown) => Promise<void> | void;
  onMove?: (move: KanbanRendererMove) => Promise<void> | void;
  onReorder?: (rowId: string, beforeRowId?: string) => Promise<void> | void;
  getRowContextMenuActions?: (row: TRow) => ResourceContextAction[];
}

export const buildKanbanRendererListItems = <TRow extends KanbanRendererRow>(
  input: BuildKanbanRendererListItemsInput<TRow>,
) => {
  const {
    settings,
    sorts,
    search,
    visibleRows,
    grouped,
    attributes,
    onRowClick,
    onActionError,
    onAttributeChange,
    onReorder,
    onMove,
    getRowContextMenuActions,
  } = input;
  // A sorted view decides its own order, so rows only accept drops that keep a manual order.
  const supportsManualReorder = sorts.length === 0;
  // Sorted rows can only move to another group, so they need a grouped list with more than one group.
  const canDragRows = supportsManualReorder
    ? Boolean(onMove || onAttributeChange || onReorder)
    : settings.columnGrouping !== NO_GROUPING &&
      (grouped.length > 1 || grouped.some((column) => column.subgroups.length > 1)) &&
      Boolean(onMove || onAttributeChange);
  const sortFields = withTitleField(attributes);
  const sorted = (rows: KanbanRendererRow[]) => (input.presorted ? rows : sortRowsByView(rows, sorts, sortFields));
  const listDisplayProperties = settings.displayProperties.filter((property) => property !== "id");
  const getStatusPresentation = (attributeId: string, key: string) => {
    const descriptor = findAttribute(attributes, attributeId);
    const option = descriptor ? findEnumOption(descriptor.type, key) : undefined;
    return {
      statusColorPalette: option?.color,
      statusIcon: getIconComponent(option?.icon),
    };
  };
  const getRowStatusPresentation = (row: TRow) => {
    const status = row.attributes.status;
    if (typeof status !== "string") return {};
    return getStatusPresentation("status", status);
  };
  const remainingRows = (group: { count?: number; rows: KanbanRendererRow[] }) =>
    input.hasPageGroupCounts && group.count !== undefined ? Math.max(0, group.count - group.rows.length) : undefined;

  const toListItem = (row: TRow, placement?: { columnKey?: string; rowKey?: string }): KanbanRendererListItem => {
    const { text, rest } = collectRowText(row, attributes, listDisplayProperties);
    const shorthand = typeof row.attributes.id === "string" ? row.attributes.id : undefined;

    return {
      id: row.id,
      eyebrow: shorthand && shorthand !== row.title ? shorthand : undefined,
      title: row.title,
      ...text,
      emphasized: row.emphasized,
      highlight: search,
      ...getRowStatusPresentation(row),
      badges: collectDisplayBadges(row, attributes, rest),
      customSlots: collectDisplayCustomSlots(row, attributes, rest),
      contextMenuActions: getRowContextMenuActions?.(row),
      onClick: () => onRowClick?.(row),
      onBadgeChange: onAttributeChange
        ? (attributeId: string, value: unknown) =>
            runKanbanAction("Update attribute", () => onAttributeChange(row.id, attributeId, value), onActionError)
        : undefined,
      draggable: canDragRows,
      onDropRow:
        supportsManualReorder && (onMove || onAttributeChange || onReorder)
          ? (draggedId) =>
              runKanbanAction(
                "Move row",
                async () => {
                  const targetColumnKey = resolveListDropTargetColumnKey(settings.columnGrouping, placement);
                  if (onMove)
                    return onMove(
                      buildKanbanMove({
                        rowId: draggedId,
                        ...settings,
                        sorts,
                        targetColumnId: targetColumnKey,
                        targetGroupKey: placement?.rowKey,
                        beforeRowId: row.id,
                      }),
                    );
                  if (targetColumnKey && settings.columnGrouping !== NO_GROUPING && onAttributeChange) {
                    await onAttributeChange(draggedId, settings.columnGrouping, targetColumnKey);
                  }
                  if (settings.rowGrouping !== NO_GROUPING && placement?.rowKey && onAttributeChange) {
                    await onAttributeChange(draggedId, settings.rowGrouping, placement.rowKey);
                  }
                  await onReorder?.(draggedId, row.id);
                },
                onActionError,
              )
          : undefined,
    };
  };

  const toGroupListItem = (
    group: { key: string; label: string; rows: KanbanRendererRow[]; count?: number },
    parent?: { columnKey: string },
  ): KanbanRendererListItem => {
    const groupingAttributeId = parent ? settings.rowGrouping : settings.columnGrouping;
    return {
      id: parent ? `group::${parent.columnKey}::${group.key}` : `group::${group.key}`,
      title: group.label,
      isGroup: true,
      countBadge: group.count ?? group.rows.length,
      remainingRows: remainingRows(group),
      ...getStatusPresentation(groupingAttributeId, group.key),
      onDropRow:
        (onMove || onAttributeChange) && settings.columnGrouping !== NO_GROUPING
          ? (draggedId) =>
              runKanbanAction(
                "Move row",
                async () => {
                  const columnKey = parent?.columnKey ?? group.key;
                  if (onMove) {
                    const move = buildKanbanMove({
                      rowId: draggedId,
                      ...settings,
                      sorts,
                      targetColumnId: columnKey,
                      targetGroupKey: parent ? group.key : undefined,
                    });
                    return onMove({ rowId: move.rowId, attributes: move.attributes });
                  }
                  await onAttributeChange!(draggedId, settings.columnGrouping, columnKey);
                  if (settings.rowGrouping !== NO_GROUPING && parent) {
                    await onAttributeChange!(draggedId, settings.rowGrouping, group.key);
                  }
                },
                onActionError,
              )
          : undefined,
      children: sorted(group.rows).map((row) =>
        toListItem(row as TRow, {
          columnKey: parent?.columnKey ?? group.key,
          rowKey: parent ? group.key : undefined,
        }),
      ),
    };
  };

  if (settings.columnGrouping === NO_GROUPING) {
    return sorted(visibleRows).map((row) => toListItem(row as TRow));
  }

  return grouped.map((column) => {
    if (!column.subgroups.length) return toGroupListItem(column);
    const children = column.subgroups.map((group) => toGroupListItem(group, { columnKey: column.key }));
    return {
      id: `group::${column.key}`,
      title: column.label,
      isGroup: true,
      countBadge: column.count ?? column.rows.length,
      remainingRows: children.some((group) => group.remainingRows) ? 0 : remainingRows(column),
      ...getStatusPresentation(settings.columnGrouping, column.key),
      onDropRow:
        onMove || onAttributeChange
          ? (draggedId: string) =>
              runKanbanAction(
                "Move row",
                () =>
                  onMove
                    ? onMove({
                        rowId: draggedId,
                        attributes: buildKanbanMove({
                          rowId: draggedId,
                          ...settings,
                          sorts,
                          targetColumnId: column.key,
                        }).attributes,
                      })
                    : onAttributeChange!(draggedId, settings.columnGrouping, column.key),
                onActionError,
              )
          : undefined,
      children,
    };
  });
};
