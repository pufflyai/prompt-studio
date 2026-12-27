import type { ViewFilterGroup, ViewFilterRule, ViewSort } from "@pstdio/sdk/extensions";
import type { ResourceContextAction } from "@/components/overlays/resource-context-menu";
import { findField, formatFieldText } from "../collection-view/collection-view-fields";
import { filterRowsByView } from "../collection-view/collection-view-filter";
import { searchRows } from "../collection-view/collection-view-search";
import { sortRowsByView } from "../collection-view/collection-view-sort";
import type { BoardCardParts } from "./board-layout";
import type { BoardColumnConfig, KanbanRendererProps } from "./kanban-renderer";
import { type KanbanActionErrorHandler, runKanbanAction } from "./kanban-renderer-action";
import type { KanbanRendererBoardColumn, KanbanRendererBoardGroup } from "./kanban-renderer-board";
import { groupRows, type KanbanRendererColumnGroup } from "./kanban-renderer-grouping";
import { collectDisplayBadges, collectDisplayCustomSlots, findEnumOption } from "./kanban-renderer-helpers";
import {
  type AttributeDescriptor,
  findAttribute,
  type KanbanRendererRow,
  type KanbanRendererSettings,
  NO_GROUPING,
} from "./types";

export const rowEyebrow = (row: KanbanRendererRow) => {
  const shorthand = row.attributes.id;
  return typeof shorthand === "string" && shorthand ? shorthand : row.id;
};

interface NarrowKanbanRowsInput<TRow extends KanbanRendererRow> {
  providerFiltered?: boolean;
  laneRules?: ViewFilterRule[];
  rows: TRow[];
  filter: ViewFilterGroup;
  fields: AttributeDescriptor[];
  attributes: AttributeDescriptor[];
  settings: KanbanRendererSettings;
  search: string;
}

/** Applies the view's filter, then the search, and counts each column before search narrowed it. */
export const narrowKanbanRows = <TRow extends KanbanRendererRow>(input: NarrowKanbanRowsInput<TRow>) => {
  const { rows, filter, fields, attributes, settings, search } = input;
  if (input.providerFiltered) return { filteredRows: rows, visibleRows: rows, columnTotals: new Map<string, number>() };
  const displayProperties = settings.displayProperties.filter((property) => property !== "id");
  const showsId = settings.displayProperties.includes("id");
  // Lists always show a row's short id. Boards show an id only when it is a display property.
  const idTexts = (row: KanbanRendererRow) => {
    if (settings.viewMode === "list") return typeof row.attributes.id === "string" ? [row.attributes.id] : [];
    return showsId ? [rowEyebrow(row)] : [];
  };
  // Search matches only what a row shows: its title, its id when shown, and its visible properties.
  const searchTexts = (row: KanbanRendererRow) => [
    row.title,
    ...idTexts(row),
    ...displayProperties.flatMap((id) => {
      const field = findField(attributes, id);
      return field ? formatFieldText(row, field) : [];
    }),
  ];
  const matchingView = filterRowsByView(rows, filter, fields);
  const filteredRows = input.laneRules?.length
    ? filterRowsByView(
        matchingView,
        { conjunction: "and", rules: input.laneRules },
        // Lane rules may target fields hidden from the user-facing filter menu.
        fields.map((field) => (field.filterable === false ? { ...field, filterable: true } : field)),
      )
    : matchingView;
  const visibleRows = searchRows(filteredRows, search, searchTexts);
  const columns = groupRows(filteredRows, {
    attributes,
    columnGrouping: settings.columnGrouping,
    rowGrouping: NO_GROUPING,
  });
  const columnTotals = new Map(columns.map((column) => [column.key, column.rows.length]));
  return { filteredRows, visibleRows, columnTotals };
};

interface BuildKanbanBoardColumnsInput<TRow extends KanbanRendererRow> {
  renderCard?: KanbanRendererProps<TRow>["renderCard"];
  presorted?: boolean;
  grouped: KanbanRendererColumnGroup[];
  settings: KanbanRendererSettings;
  sorts: ViewSort[];
  fields: AttributeDescriptor[];
  attributes: AttributeDescriptor[];
  search: string;
  /** Cards per column before search, set only while a search is active. */
  columnTotals?: Map<string, number>;
  getBoardColumnConfig?: (groupKey: string) => BoardColumnConfig;
  getRowContextMenuActions?: (row: TRow) => ResourceContextAction[];
  onAttributeChange?: (rowId: string, attributeId: string, value: unknown) => Promise<void> | void;
  onActionError?: KanbanActionErrorHandler;
  onRowClick?: (row: TRow) => void;
}

/** Sorts order cards inside each column; columns keep the grouping field's order. */
export const buildKanbanBoardColumns = <TRow extends KanbanRendererRow>(input: BuildKanbanBoardColumnsInput<TRow>) => {
  const { grouped, settings, sorts, fields, attributes, search, columnTotals } = input;
  const { renderCard, getBoardColumnConfig, getRowContextMenuActions, onAttributeChange, onActionError, onRowClick } =
    input;
  const displayProperties = settings.displayProperties.filter((property) => property !== "id");
  const showsId = settings.displayProperties.includes("id");
  const columnField = findAttribute(attributes, settings.columnGrouping);
  const toBoardItems = (rows: KanbanRendererRow[]) =>
    (input.presorted ? rows : sortRowsByView(rows, sorts, fields)).map((row) => ({
      id: row.id,
      get contextMenuActions() {
        return getRowContextMenuActions?.(row as TRow);
      },
      get cardProps() {
        return {
          eyebrow: showsId ? rowEyebrow(row) : undefined,
          title: row.title,
          renderContent: renderCard
            ? (body: import("react").ReactNode, parts: BoardCardParts) => renderCard(row as TRow, body, parts)
            : undefined,
          highlight: search,
          badges: collectDisplayBadges(row, attributes, displayProperties),
          customSlots: collectDisplayCustomSlots(row, attributes, displayProperties),
          onBadgeChange: onAttributeChange
            ? (attributeId: string, value: unknown) =>
                runKanbanAction("Update attribute", () => onAttributeChange(row.id, attributeId, value), onActionError)
            : undefined,
          onClick: () => onRowClick?.(row as TRow),
        };
      },
    }));

  return grouped.map((column): KanbanRendererBoardColumn => {
    const columnConfig = getBoardColumnConfig?.(column.key) ?? {};
    // Column color follows the enum option when the contribution does not
    // provide one, while row display badges stay visually neutral.
    const enumOption = columnField ? findEnumOption(columnField.type, column.key) : undefined;
    const groups: KanbanRendererBoardGroup[] | undefined =
      column.subgroups.length > 0
        ? column.subgroups.map((subgroup) => ({
            key: subgroup.key,
            label: subgroup.label,
            count: subgroup.count,
            items: toBoardItems(subgroup.rows),
          }))
        : undefined;

    return {
      id: column.key,
      count: column.count,
      label: column.label,
      color: columnConfig.color ?? enumOption?.color,
      icon: enumOption?.icon ?? "circle",
      canCreate: columnConfig.canCreate ?? false,
      actions: columnConfig.actions ?? [],
      items: groups
        ? [...new Map(groups.flatMap((group) => group.items).map((item) => [item.id, item])).values()]
        : toBoardItems(column.rows),
      groups,
      totalCount: columnTotals?.get(column.key),
    };
  });
};
