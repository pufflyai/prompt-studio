export { parseViewDate } from "@pstdio/sdk/data";

import { parseViewDate } from "@pstdio/sdk/data";
import { VIEW_FILTER_CONDITIONS } from "@pstdio/sdk/extensions";
import { enumOptionLabel } from "../kanban-renderer/kanban-renderer-enum-helpers";
import type { AttributeDescriptor, KanbanRendererRow } from "../kanban-renderer/types";

/** Every kanban row has a title. Views filter, sort, and search it as a text field. */
export const TITLE_FIELD: AttributeDescriptor = {
  id: "title",
  label: "Title",
  type: { kind: "string" },
  filterable: true,
  sortable: true,
};

export const withTitleField = (attributes: AttributeDescriptor[]) =>
  attributes.some((attribute) => attribute.id === TITLE_FIELD.id) ? attributes : [TITLE_FIELD, ...attributes];

export const findField = (fields: AttributeDescriptor[], id: string) => fields.find((field) => field.id === id);

export const isOptionField = (field: AttributeDescriptor) =>
  field.type.kind === "enum" || field.type.kind === "enum-multi" || field.type.kind === "user";

/** enum-multi fields hold several values, so one order does not exist. */
export const canSortField = (field: AttributeDescriptor) => field.sortable === true && field.type.kind !== "enum-multi";

export const fieldConditions = (field: AttributeDescriptor) => VIEW_FILTER_CONDITIONS[field.type.kind];

/**
 * Read a typed attribute value out of a row. enum-multi normalizes to an array;
 * single-valued kinds normalize to undefined when missing.
 */
export const getAttributeValue = (row: KanbanRendererRow, descriptor: AttributeDescriptor) => {
  const raw = descriptor === TITLE_FIELD ? row.title : row.attributes[descriptor.id];
  if (descriptor.type.kind === "enum-multi") {
    if (Array.isArray(raw)) return raw.filter((entry): entry is string => typeof entry === "string");
    return [] as string[];
  }
  return raw;
};

export const getAttributeStringValues = (row: KanbanRendererRow, descriptor: AttributeDescriptor): string[] => {
  const value = getAttributeValue(row, descriptor);
  if (descriptor.type.kind === "boolean") return typeof value === "boolean" ? [String(value)] : [];
  if (descriptor.type.kind === "enum-multi") return value as string[];
  if (value === null || value === undefined) return [];
  if (typeof value === "string") return value === "" ? [] : [value];
  if (typeof value === "number" || typeof value === "boolean") return [String(value)];
  return [];
};

/** The text a view shows for a field: option labels, dates as dates, everything else as written. */
export const formatFieldText = (row: KanbanRendererRow, field: AttributeDescriptor) => {
  const values = getAttributeStringValues(row, field);
  if (field.type.kind === "enum" || field.type.kind === "enum-multi")
    return values.map((value) => enumOptionLabel(field.type, value));
  if (field.type.kind !== "date") return values;
  const date = parseViewDate(getAttributeValue(row, field));
  return date ? [date.toLocaleDateString()] : values;
};
