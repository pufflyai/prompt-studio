import {
  type BoardField,
  type BoardViewSettings,
  type KanbanViewSettings,
  normalizeBooleanViewRule,
} from "pst-api-contracts";
import { normalizeSubGroupings } from "pst-api-contracts/collections";
import {
  type DataTableRendererSettings,
  DEFAULT_DATA_TABLE_SETTINGS,
  VIEW_FILTER_CONDITIONS,
  type ViewFilterCondition,
  type ViewFilterGroup,
  type ViewFilterRule,
  type ViewSort,
} from "pst-api-contracts/extension-kernel";
import { idsFor } from "./view-rules";

type BoardDefaults =
  | { kind: "collection" | "kanban" | "resourceList"; settings: KanbanViewSettings }
  | { kind: "dataTable"; settings: DataTableRendererSettings };
interface SavedViewState {
  settings: BoardViewSettings;
  filter: ViewFilterGroup;
  sorts: ViewSort[];
}

// Single-value and multi-value option fields name the same idea differently, so a rule survives
// a field that changes between them. Saved views from before rules existed also rely on this.
const equivalentConditions: Partial<Record<ViewFilterCondition, ViewFilterCondition>> = {
  "is-any-of": "has-any-of",
  "has-any-of": "is-any-of",
  "is-none-of": "has-none-of",
  "has-none-of": "is-none-of",
};
/**
 * Removes what refers to fields or options that are gone. A rule whose condition no longer fits its
 * field is kept: the renderer skips it, and it works again if the field returns to its old kind.
 */
const cleanRule = (rule: ViewFilterRule, fields: BoardField[]) => {
  const field = fields.find((field) => field.id === rule.attributeId && field.filterable);
  if (!field) return [];
  rule = normalizeBooleanViewRule(rule, field);
  const accepted = VIEW_FILTER_CONDITIONS[field.kind];
  const fits = accepted.includes(rule.condition);
  const equivalent = equivalentConditions[rule.condition];
  const fitsEquivalent = !fits && equivalent !== undefined && accepted.includes(equivalent);
  const condition = fitsEquivalent && equivalent ? equivalent : rule.condition;
  const options = field.options;
  const values = Array.isArray(rule.value) ? rule.value : undefined;
  const kept = options ? values?.filter((value) => options.some((option) => option.value === value)) : undefined;
  if (values?.length && kept?.length === 0) return [];
  return [kept ? { ...rule, condition, value: kept } : { ...rule, condition }];
};
const cleanFilter = (filter: ViewFilterGroup, fields: BoardField[]): ViewFilterGroup => ({
  ...filter,
  rules: filter.rules.flatMap((rule) => cleanRule(rule, fields)),
  ...(filter.groups ? { groups: filter.groups.map((group) => cleanFilter(group, fields)) } : {}),
});
const grouping = (value: string, fallback: string, fields: BoardField[]) => {
  const ids = ["none", ...idsFor(fields, "groupable")];
  if (ids.includes(value)) return value;
  return ids.includes(fallback) ? fallback : "none";
};
const cleanKanbanSettings = (settings: KanbanViewSettings, defaults: KanbanViewSettings, fields: BoardField[]) => {
  const columnGrouping = grouping(settings.columnGrouping, defaults.columnGrouping, fields);
  const rowGrouping = grouping(settings.rowGrouping, defaults.rowGrouping, fields);
  const swimlanes = settings.swimlanes === "extension" ? undefined : settings.swimlanes;
  const laneField = fields.find(
    (f) =>
      f.id === swimlanes?.field && f.groupable && f.kind === "enum" && f.id !== columnGrouping && f.id !== rowGrouping,
  );
  const values = swimlanes?.values?.filter(
    (value) => !laneField?.options || laneField.options.some((option) => option.value === value),
  );
  // Sub-groupings must stay valid against the grouping that survives, or later edits would fail.
  const subGroupings = settings.subGroupings
    ? normalizeSubGroupings(
        columnGrouping,
        settings.subGroupings.filter((id) => idsFor(fields, "groupable").includes(id)),
      )
    : undefined;
  return {
    ...settings,
    columnGrouping,
    rowGrouping,
    ...(swimlanes
      ? { swimlanes: laneField && values?.length !== 0 ? { field: laneField.id, ...(values ? { values } : {}) } : null }
      : {}),
    ...(subGroupings ? { subGroupings } : {}),
    displayProperties: settings.displayProperties.filter((id) => idsFor(fields, "displayable").includes(id)),
  };
};
const cleanDataTableSettings = (
  settings: DataTableRendererSettings,
  defaults: DataTableRendererSettings,
  fields: BoardField[],
) => {
  const known = (id: string) => fields.some((field) => field.id === id);
  return {
    ...settings,
    grouping: grouping(settings.grouping, defaults.grouping, fields),
    hiddenColumns: settings.hiddenColumns.filter(known),
    columnOrder: settings.columnOrder.filter(known),
  };
};
// A collection can outlive its native presentation. Keep the saved settings family
// while headless and restore compatible defaults on adoption by a different native surface.
export const compatibleSettings = (board: BoardDefaults, settings: BoardViewSettings) => {
  if (board.kind === "collection") return settings;
  if (board.kind === "dataTable" || "hiddenColumns" in settings)
    return board.kind === "dataTable" && "hiddenColumns" in settings ? settings : board.settings;
  if (
    board.kind === "resourceList" &&
    (settings.viewMode !== "list" || settings.rowGrouping !== "none" || settings.swimlanes)
  )
    return board.settings;
  if (board.kind === "kanban" && settings.subGroupings) return board.settings;
  return settings;
};
const cleanSettings = (board: BoardDefaults, saved: BoardViewSettings, fields: BoardField[]) => {
  const settings = compatibleSettings(board, saved);
  if ("hiddenColumns" in settings) {
    if (board.kind === "kanban" || board.kind === "resourceList") return board.settings;
    return cleanDataTableSettings(
      settings,
      board.kind === "dataTable" ? board.settings : DEFAULT_DATA_TABLE_SETTINGS,
      fields,
    );
  }
  return board.kind === "dataTable" ? board.settings : cleanKanbanSettings(settings, board.settings, fields);
};

/** Drops the parts of a saved view that no longer fit its board's fields. */
export const cleanBoardView = (board: BoardDefaults, view: SavedViewState, fields?: BoardField[]) => {
  if (!fields?.length) return { settings: view.settings, filter: view.filter, sorts: view.sorts.slice(0, 1) };
  return {
    settings: cleanSettings(board, view.settings, fields),
    filter: cleanFilter(view.filter, fields),
    sorts: view.sorts.filter((sort) => fields.some((field) => field.id === sort.attributeId)).slice(0, 1),
  };
};
