import type { CollectionQueryField } from "@pstdio/sdk/data";
import type { StorageExpression, StorageRecordQuery } from "@pstdio/sdk/extensions";
import type { Deadline } from "../milestones/contracts";
import { sortedBySortOrder } from "../utils/sort";
import { isSingleSelectTicketTag, ticketTagAttributeId } from "./ticket-tags";
import type { StoredStatus, StoredTag } from "./types";

export const ticketTagViewField = (tag: StoredTag) => {
  const selected: StorageExpression = {
    each: { get: { field: "tags" }, key: tag.id },
    as: "selection",
    mode: "filter",
    where: {
      op: "eq",
      args: [
        {
          get: { literal: Object.fromEntries(tag.options.map(({ id }) => [id, true])) },
          key: { variable: "selection" },
        },
        { literal: true },
      ],
    },
  };
  return isSingleSelectTicketTag(tag)
    ? { type: "string" as const, expression: { op: "first" as const, args: [selected] } }
    : { type: "array" as const, expression: selected };
};

const namedOptions = (items: { id: string; name: string }[]) =>
  items.map(({ id, name }) => ({ value: id, label: name }));

// Public field IDs map to indexed values. Card appearance and controls belong to the board.
export const ticketViewFields = (
  statuses: StoredStatus[],
  tags: StoredTag[],
  deadlines: readonly Deadline[],
  computed: NonNullable<StorageRecordQuery["computed"]>,
  requested: ReadonlySet<string>,
  instantOrder = true,
) => {
  const fields: Record<string, CollectionQueryField> = {
    title: { field: "title", kind: "string" },
    parentId: {
      field: "parentId",
      kind: "string",
      filter: ({ condition, value }) =>
        condition === "is" && typeof value === "string" ? { field: "parentId", op: "eq", value } : undefined,
    },
    status: { field: "statusId", kind: "enum", options: namedOptions(sortedBySortOrder(statuses)) },
    archived: {
      field: "archiveState",
      kind: "enum",
      options: [
        { value: "active", label: "Active" },
        { value: "archived", label: "Archived" },
      ],
    },
    created: { field: "createdAt", kind: "date", ...(instantOrder ? { orderField: "createdInstant" } : {}) },
    updated: { field: "updatedAt", kind: "date", ...(instantOrder ? { orderField: "updatedInstant" } : {}) },
    id: { field: "breadcrumb", kind: "string" },
    parent: { field: "parentShorthand", kind: "string" },
  };
  for (const tag of tags) {
    const id = ticketTagAttributeId(tag);
    const field = `tag:${tag.id}`;
    fields[id] = {
      field,
      kind: isSingleSelectTicketTag(tag) ? "enum" : "enum-multi",
      options: namedOptions(sortedBySortOrder(tag.options)),
    };
    if (requested.has(id) || requested.has(field)) computed[field] = ticketTagViewField(tag);
  }
  Object.assign(fields, {
    milestone: {
      field: "milestone",
      kind: "enum",
      options: deadlines.map(({ id, name, date }) => ({ value: id, label: name || date })),
    },
    milestoneDate: { field: "milestoneDate", kind: "date" },
    milestoneState: {
      field: "milestoneState",
      kind: "enum",
      options: [
        { value: "unscheduled", label: "Unscheduled" },
        { value: "open", label: "Open" },
        { value: "complete", label: "Complete" },
        { value: "completed-past", label: "Completed past milestone" },
      ],
    },
    needsAttention: {
      field: "needsAttention",
      kind: "enum",
      options: [
        { value: "yes", label: "Yes" },
        { value: "no", label: "No" },
      ],
    },
    reviewRequests: {
      field: "reviewRequests",
      kind: "enum",
      options: [
        { value: "requested", label: "Review requested" },
        { value: "answered", label: "Review answered" },
      ],
    },
  } satisfies Record<string, CollectionQueryField>);
  return fields;
};

export const ticketViewComputedFields = (computed: NonNullable<StorageRecordQuery["computed"]>, inputs: unknown[]) => {
  const selected: NonNullable<StorageRecordQuery["computed"]> = {};
  const visit = (input: unknown) => {
    if (!input || typeof input !== "object") return;
    if (Array.isArray(input)) return input.forEach(visit);
    for (const [key, value] of Object.entries(input)) {
      if (key === "literal") continue;
      if (key === "field" && typeof value === "string" && computed[value] && !selected[value]) {
        selected[value] = computed[value];
        visit(selected[value]);
      }
      visit(value);
    }
  };
  inputs.forEach(visit);
  return selected;
};
