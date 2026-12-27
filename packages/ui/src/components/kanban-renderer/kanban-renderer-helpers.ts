import type { ViewFilterGroup } from "@pstdio/sdk/extensions";
import { isNavigationHref } from "pst-api-contracts/collections";
import { createElement, type ReactNode } from "react";
import { getAttributeStringValues, getAttributeValue } from "../collection-view/collection-view-fields";
import { filterRowsByView } from "../collection-view/collection-view-filter";
import { emptyGroupKey, groupKey } from "../collection-view/collection-view-grouping";
import { CollectionBadge } from "./collection-badge";
import type { AttributeBadge } from "./kanban-renderer-badge-helpers";
import { renderEnumBadge, renderMultiEnumBadge } from "./kanban-renderer-badge-helpers";
import { getEnumOptions, toTitleCase } from "./kanban-renderer-enum-helpers";
import type { AttributeDescriptor, CollectionBadgeItem, KanbanRendererRow } from "./types";
import { findAttribute, NO_GROUPING } from "./types";

export type { AttributeBadge } from "./kanban-renderer-badge-helpers";
export { enumOptionLabel, findEnumOption, getEnumOptions, toTitleCase } from "./kanban-renderer-enum-helpers";

const formatDateValue = (value: unknown) => {
  if (typeof value !== "string" || value === "") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString();
};

const formatNumberValue = (value: unknown) => {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && value !== "" && !Number.isNaN(Number(value))) return value;
  return null;
};

const formatStringValue = (value: unknown) => {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") return value === "" ? null : value;
  return String(value);
};

const isRenderableNode = (value: unknown) => value !== null && value !== undefined && value !== false;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const textValue = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined);

const isCollectionResource = (value: unknown): value is NonNullable<CollectionBadgeItem["resource"]> =>
  isRecord(value) && typeof value.type === "string" && typeof value.id === "string";

const normalizeCollectionBadgeItems = (value: unknown) => {
  if (!Array.isArray(value)) return [];

  return value.flatMap((item) => {
    if (!isRecord(item)) return [];
    const id = textValue(item.id);
    if (!id) return [];
    const label = textValue(item.label) ?? id;
    const icon = textValue(item.icon);
    const color = textValue(item.color);
    const tooltip = textValue(item.tooltip);
    const resource = isCollectionResource(item.resource) ? item.resource : undefined;
    const action = item.action ?? item.target;
    const external =
      isRecord(action) && action.kind === "href" && isNavigationHref(action.href, globalThis.location?.origin);
    return [{ id, label, icon, color, tooltip, resource, external }];
  });
};

export const renderBadgeListDisplay = (
  descriptor: AttributeDescriptor,
  value: unknown,
  row: KanbanRendererRow,
  openResource?: (resource: NonNullable<CollectionBadgeItem["resource"]>) => void,
  getItemAction?: (id: string) => (() => void) | undefined,
): ReactNode => {
  if (descriptor.display?.kind !== "badge-list") return null;
  const items = normalizeCollectionBadgeItems(row.attributes[descriptor.display.itemsAttributeId]);
  if (items.length === 0) return null;

  const selectedId = typeof value === "string" ? value : undefined;
  const selectedItem = items.find((item) => item.id === selectedId) ?? items[0];
  if (!selectedItem) return null;

  const orderedItems = [selectedItem, ...items.filter((item) => item.id !== selectedItem.id)];
  return orderedItems.map((item) =>
    createElement(CollectionBadge, {
      key: item.id,
      label: item.label,
      icon: item.resource?.icon ?? item.icon,
      iconColor: textValue(item.resource?.iconColor),
      iconLabel: textValue(item.resource?.iconLabel),
      external: item.external,
      color: item.color,
      tooltip: item.tooltip,
      onClick:
        getItemAction?.(item.id) ?? (item.resource && openResource ? () => openResource(item.resource!) : undefined),
    }),
  );
};

const plainText = (descriptor: AttributeDescriptor, row: KanbanRendererRow) => {
  const value = getAttributeValue(row, descriptor);
  if (descriptor.type.kind === "date") return formatDateValue(value);
  return descriptor.type.kind === "number" ? formatNumberValue(value) : formatStringValue(value);
};

export interface RowText {
  lead?: { text: string; width?: number };
  summary?: string;
}

/** Splits the properties a list places around the title from the ones at the end of the row. */
export const collectRowText = (row: KanbanRendererRow, attributes: AttributeDescriptor[], properties: string[]) => {
  const text: RowText = {};
  const rest = properties.filter((id) => {
    const descriptor = findAttribute(attributes, id);
    const display = descriptor?.display;
    if (!descriptor || display?.kind !== "text" || (display.position ?? "end") === "end") return true;
    const value = plainText(descriptor, row) ?? "";
    // A row without a value keeps the column, so titles stay aligned.
    if (display.position === "lead") text.lead = { text: value, width: display.width };
    else if (value) text.summary = value;
    return false;
  });
  return { text, rest };
};

/**
 * Per-type default cell summary used by the card / list end-content. Returns
 * null when the attribute has no displayable value.
 */
export const renderAttributeBadge = (
  descriptor: AttributeDescriptor,
  row: KanbanRendererRow,
): AttributeBadge | null => {
  const type = descriptor.type;
  const value = getAttributeValue(row, descriptor);

  if (descriptor.render || descriptor.display?.kind === "badge-list") return null;
  if (type.kind === "enum") return renderEnumBadge(descriptor, type, value);
  if (type.kind === "enum-multi") return renderMultiEnumBadge(descriptor, type, value);
  if (type.kind === "boolean" && typeof value === "boolean") {
    return {
      attributeId: descriptor.id,
      attributeLabel: descriptor.label,
      label: value ? "On" : "Off",
      value,
      isEditable: descriptor.editable === true,
    };
  }

  const label = plainText(descriptor, row);
  if (!label) return null;
  if (descriptor.display?.kind === "text") return { attributeId: descriptor.id, label, plain: true };
  return { attributeId: descriptor.id, label, ...(type.kind === "user" && { color: "blue" }) };
};

export const collectDisplayBadges = (
  row: KanbanRendererRow,
  attributes: AttributeDescriptor[],
  displayProperties: string[],
): AttributeBadge[] => {
  const badges: AttributeBadge[] = [];
  for (const id of displayProperties) {
    const descriptor = findAttribute(attributes, id);
    if (!descriptor || descriptor.displayable === false) continue;
    const badge = renderAttributeBadge(descriptor, row);
    if (badge) badges.push(badge);
  }
  return badges;
};

export const collectDisplayCustomSlots = (
  row: KanbanRendererRow,
  attributes: AttributeDescriptor[],
  displayProperties: string[],
): ReactNode[] => {
  const slots: ReactNode[] = [];
  for (const id of displayProperties) {
    const descriptor = findAttribute(attributes, id);
    if (!descriptor || descriptor.displayable === false) continue;

    const value = getAttributeValue(row, descriptor);
    const slot = descriptor.render ? descriptor.render(value, row) : renderBadgeListDisplay(descriptor, value, row);
    if (isRenderableNode(slot)) slots.push(slot);
  }
  return slots;
};

const collectValuesFromRows = (rows: KanbanRendererRow[], descriptor: AttributeDescriptor) => {
  const values = new Set<string>();
  for (const row of rows) {
    for (const value of getAttributeStringValues(row, descriptor)) values.add(value);
  }
  return values;
};

export interface FilterCategoryView {
  id: string;
  label: string;
  selectionMode: "multiple";
  options: { value: string; label: string; color?: string; icon?: string | null }[];
}

/**
 * Build the filter menu's category list from the declared attributes. Enum
 * descriptors expose their declared options first; auto-derived values from
 * the data fill in the gaps for string / date / number / user attributes (so
 * filter chips for free-form fields don't require declaring every option).
 */
export const buildFilterCategories = (
  attributes: AttributeDescriptor[],
  rows: KanbanRendererRow[],
): FilterCategoryView[] => {
  const categories: FilterCategoryView[] = [];
  for (const descriptor of attributes) {
    if (!descriptor.filterable) continue;

    if (descriptor.type.kind === "enum" || descriptor.type.kind === "enum-multi") {
      const declared = getEnumOptions(descriptor.type);
      const auto = collectValuesFromRows(rows, descriptor);
      const declaredValues = new Set(declared.map((option) => option.value));
      const undeclared = [...auto]
        .filter((value) => !declaredValues.has(value))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .map((value) => ({ value, label: toTitleCase(value) }));

      categories.push({
        id: descriptor.id,
        label: descriptor.label,
        selectionMode: "multiple",
        options: [
          ...declared.map((option) => ({
            value: option.value,
            label: option.label,
            color: option.color,
            icon: option.icon,
          })),
          ...undeclared,
        ],
      });
      continue;
    }

    const auto = [...collectValuesFromRows(rows, descriptor)]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .map((value) => ({ value, label: toTitleCase(value) }));
    categories.push({ id: descriptor.id, label: descriptor.label, selectionMode: "multiple", options: auto });
  }
  return categories;
};

export interface MenuOption {
  value: string;
  label: string;
}

export const buildGroupingOptions = (attributes: AttributeDescriptor[]): MenuOption[] => {
  const options: MenuOption[] = [{ value: NO_GROUPING, label: "None" }];
  for (const descriptor of attributes) {
    if (!descriptor.groupable) continue;
    // enum-multi is intentionally not offered for grouping (one row can hold
    // multiple values; we don't double-render).
    if (descriptor.type.kind === "enum-multi") continue;
    options.push({ value: descriptor.id, label: descriptor.label });
  }
  return options;
};

export const buildDisplayPropertyOptions = (attributes: AttributeDescriptor[]): MenuOption[] => {
  const options: MenuOption[] = [];
  for (const descriptor of attributes) {
    if (!descriptor.displayable) continue;
    options.push({ value: descriptor.id, label: descriptor.label });
  }
  return options;
};

export const resolveSubGroupingOptions = (options: MenuOption[], columnGrouping: string) => {
  if (columnGrouping === NO_GROUPING) return options.filter((option) => option.value === NO_GROUPING);
  return options.filter((option) => option.value === NO_GROUPING || option.value !== columnGrouping);
};

export const resolveListDropTargetColumnKey = (columnGrouping: string, placement?: { columnKey?: string }) => {
  if (columnGrouping === NO_GROUPING) return "all";
  return placement?.columnKey;
};

/**
 * Source rows keep the unassigned column visible. Only rules on the grouping field
 * limit which columns the filter can still show.
 */
export const resolveKnownColumnKeys = (
  columnGrouping: string,
  attributes: AttributeDescriptor[],
  filter?: ViewFilterGroup,
  structureRows: KanbanRendererRow[] = [],
  laneColumnKeys?: readonly string[],
) => {
  if (columnGrouping === NO_GROUPING) return undefined;
  const descriptor = findAttribute(attributes, columnGrouping);
  if (!descriptor || descriptor.type.kind !== "enum") return undefined;
  const keys = getEnumOptions(descriptor.type).map((option) => option.value);
  const empty = emptyGroupKey(descriptor);
  if (laneColumnKeys?.includes(empty) || structureRows.some((row) => groupKey(row, descriptor) === empty))
    keys.push(empty);
  if (filter?.conjunction !== "and") return keys;
  const candidates = keys.map((key) => ({
    id: key,
    title: key,
    attributes: key === empty ? {} : { [columnGrouping]: key },
  }));
  return filterRowsByView(
    candidates,
    { conjunction: "and", rules: filter.rules.filter((rule) => rule.attributeId === columnGrouping) },
    [descriptor],
  ).map((row) => row.id);
};
