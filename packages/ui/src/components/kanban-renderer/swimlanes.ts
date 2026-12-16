import { getAttributeStringValues } from "../collection-view/collection-view-fields";
import { emptyGroupLabel } from "../collection-view/collection-view-grouping";
import type { KanbanRendererBoardColumn, KanbanRendererBoardItem } from "./kanban-renderer-board";
import { getEnumOptions } from "./kanban-renderer-enum-helpers";
import type { AttributeDescriptor, KanbanRendererRow, KanbanRendererSettings } from "./types";

export interface Swimlane {
  label: string;
  color?: string;
  /** Undefined for the catch-all lane, which has no single drop value. */
  value?: string;
  columns: KanbanRendererBoardColumn[];
  count: number;
}

export const swimlaneFields = (settings: KanbanRendererSettings, attributes: AttributeDescriptor[]) =>
  attributes.filter(
    (field) =>
      field.groupable &&
      field.type.kind === "enum" &&
      field.id !== settings.columnGrouping &&
      field.id !== settings.rowGrouping,
  );

export const buildSwimlanes = (
  settings: KanbanRendererSettings,
  attributes: AttributeDescriptor[],
  rows: KanbanRendererRow[],
  columns: KanbanRendererBoardColumn[],
): Swimlane[] | undefined => {
  const config = settings.swimlanes;
  if (settings.viewMode !== "board" || !config || config === "extension") return;
  const field = swimlaneFields(settings, attributes).find((f) => f.id === config.field);
  if (!field) return;
  const options = getEnumOptions(field.type);
  const byValue = new Map(options.map((option) => [option.value, option]));
  const selected = config.values?.flatMap((value) => byValue.get(value) ?? []) ?? options;
  const lanes = new Map<string | undefined, Swimlane>();
  const addLane = (label: string, value?: string, color?: string) => {
    const lane: Swimlane = {
      label,
      value,
      color,
      count: 0,
      columns: columns.map((column) => ({ ...column, items: [], groups: [], count: 0, totalCount: undefined })),
    };
    lanes.set(value, lane);
    return lane;
  };
  if (config.values && !selected.length) return;
  for (const option of selected) addLane(option.label, option.value, option.color);
  const empty = emptyGroupLabel(field);
  const membership = new Map<string, Swimlane>();
  const hasOther = options.some((option) => !lanes.has(option.value));
  if (hasOther) addLane("Other");
  for (const row of rows) {
    const [value] = getAttributeStringValues(row, field);
    const lane =
      value !== undefined && byValue.has(value)
        ? (lanes.get(value) ?? lanes.get(undefined))
        : (lanes.get("") ?? addLane(empty, ""));
    if (lane) membership.set(row.id, lane);
  }
  partitionColumns(columns, membership);
  return [...lanes.values()].filter((lane) => lane.count || lane.value !== undefined);
};

const partitionColumns = (columns: KanbanRendererBoardColumn[], membership: Map<string, Swimlane>) => {
  // Partition the already filtered, sorted page. Provider counts span lanes, so only
  // the shared column headers retain those counts.
  for (const [index, column] of columns.entries()) {
    for (const item of column.items) {
      const lane = membership.get(item.id);
      if (!lane) continue;
      const cell = lane.columns[index];
      cell.items.push(item);
      cell.count = cell.items.length;
      lane.count++;
    }
    for (const group of column.groups ?? []) {
      const buckets = new Map<Swimlane, KanbanRendererBoardItem[]>();
      for (const item of group.items) {
        const lane = membership.get(item.id);
        if (!lane) continue;
        const items = buckets.get(lane) ?? [];
        items.push(item);
        buckets.set(lane, items);
      }
      for (const [lane, items] of buckets) lane.columns[index].groups?.push({ ...group, items, count: items.length });
    }
  }
};

// A catch-all has no single destination value. Only reorder cards already in it.
export const canDropInLane = (lane: Swimlane | undefined, id: string | undefined) =>
  !lane || lane.value !== undefined || lane.columns.some((column) => column.items.some((item) => item.id === id));

export const cleanSwimlanes = (settings: KanbanRendererSettings, attributes: AttributeDescriptor[]) => {
  const config = settings.swimlanes;
  if (!config || config === "extension") return config;
  const field = swimlaneFields(settings, attributes).find((f) => f.id === config.field);
  if (!field) return null;
  if (!config.values) return config;
  const options = new Set(getEnumOptions(field.type).map((o) => o.value));
  const values = config.values.filter((value) => options.has(value));
  if (!values.length) return null;
  return values.length === config.values.length ? config : { field: config.field, values };
};
