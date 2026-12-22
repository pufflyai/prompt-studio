import { type CollectionQueryField, collectionViewSelection, formatViewDate } from "@pstdio/sdk/data";
import {
  type CollectionPageRequest,
  type ExtensionContextBase,
  VIEW_FILTER_CONDITIONS,
  type ViewFilterGroup,
  type ViewSort,
} from "@pstdio/sdk/extensions";
import { readMilestones } from "../milestones/store";
import { ensureTicketStorage } from "./read-migrated-tickets";
import { ensureDefaultTags, previewTicketStatuses, previewTicketTags, seedDefaultStatuses } from "./seed";
import { boardTicketIndex } from "./storage-indexes";
import { ticketViewFields } from "./ticket-view-fields";
import { activeMilestoneValue, ticketViewState } from "./ticket-view-state";
import type { StoredStatus } from "./types";
import { readWorkflowStatuses, usableWorkflowStatuses } from "./workflow-statuses";

export type TicketQueryContext = Pick<
  ExtensionContextBase,
  "files" | "projectId" | "storage" | "settings" | "resources" | "extensionId"
>;
export interface TicketSelection {
  filter?: ViewFilterGroup;
  sorts?: ViewSort[];
  page?: CollectionPageRequest;
  groups?: string[];
  // Only trusted internal callers can override field mappings or supply raw index fields.
  select?: string[];
  fieldOverrides?: Record<string, CollectionQueryField>;
}
const filterFields = (filter?: ViewFilterGroup): string[] =>
  filter ? [...filter.rules.map(({ attributeId }) => attributeId), ...(filter.groups ?? []).flatMap(filterFields)] : [];

const requestedFields = ({ filter, groups = [], select, page, sorts }: TicketSelection) =>
  new Set([
    ...filterFields(filter),
    ...groups,
    ...(!select ? (page?.fields ?? []) : []),
    ...(sorts ?? []).map(({ attributeId }) => attributeId),
    ...(page?.search ? (page.searchFields ?? page.fields) : []),
  ]);

// The SDK tolerates obsolete saved controls. A command must reject a rule that would be dropped.
const validateFilter = (fields: Record<string, CollectionQueryField>, filter?: ViewFilterGroup) => {
  if (!filter) return;
  if (!["and", "or"].includes(filter.conjunction)) throw new Error("Invalid filter conjunction");
  for (const rule of filter.rules) {
    const field = fields[rule.attributeId];
    const valid =
      VIEW_FILTER_CONDITIONS[field.kind].includes(rule.condition) &&
      collectionViewSelection({
        index: "ticket-view",
        fields: { [rule.attributeId]: field },
        filter: { conjunction: "and", rules: [rule] },
      }).where;
    if (!valid) throw new Error(`Invalid filter for ticket field: ${rule.attributeId}`);
  }
  for (const child of filter.groups ?? []) validateFilter(fields, child);
};

const projectedFields = (
  input: TicketSelection,
  requested: Set<string>,
  fields: ReturnType<typeof ticketViewFields>,
) => {
  for (const id of requested) {
    if (!Object.hasOwn(fields, id)) throw new Error(`Unknown ticket field: ${id}`);
  }
  validateFilter(fields, input.filter);
  for (const sort of input.sorts ?? []) {
    if (fields[sort.attributeId].kind === "enum-multi" || !["asc", "desc"].includes(sort.direction))
      throw new Error(`Invalid sort for ticket field: ${sort.attributeId}`);
  }
  return [...new Set(["id", "shorthand", ...(input.page?.fields ?? []).map((id) => fields[id].field)])];
};

/** Share view semantics with automation without taking a UI snapshot. */
export const prepareTicketViewQuery = async (ctx: TicketQueryContext, input: TicketSelection) => {
  await ensureTicketStorage(ctx);
  const [statuses] = await Promise.all([
    seedDefaultStatuses(ctx.storage),
    ensureDefaultTags(ctx.storage),
    readMilestones(ctx.storage),
  ]);
  return indexedTicketViewQuery(ctx, statuses, input);
};

// Read registered indexes with virtual defaults. Only foreground operations may run migrations.
export const previewTicketViewQuery = async (ctx: TicketQueryContext, input: TicketSelection) =>
  indexedTicketViewQuery(ctx, await previewTicketStatuses(ctx.storage), input);

export const indexedTicketViewQuery = async (
  ctx: TicketQueryContext,
  statuses: StoredStatus[],
  input: TicketSelection,
) => {
  const workflow = await readWorkflowStatuses(ctx, statuses);
  const before = await ctx.storage.records.query({ index: "ticket-view", fields: [], limit: 0, orderBy: [] });
  const [tags, state] = await Promise.all([
    previewTicketTags(ctx.storage),
    ticketViewState(ctx.storage, usableWorkflowStatuses(workflow)),
  ]);
  const { computed, metadata } = state;
  const groups = input.groups ?? [];
  const requested = requestedFields(input);
  const dateSort = input.sorts?.[0]?.attributeId;
  const calendarField = ({ created: "createdCalendarOnly", updated: "updatedCalendarOnly" } as Record<string, string>)[
    dateSort ?? ""
  ];
  const calendarRows = calendarField
    ? await ctx.storage.records.query({
        index: "ticket-view",
        fields: [],
        limit: 1,
        orderBy: [],
        revision: before.revision,
        where: { field: calendarField, op: "eq", value: true },
      })
    : undefined;
  const fields = ticketViewFields(
    statuses,
    tags,
    metadata.deadlines,
    computed,
    requested,
    !calendarRows?.records.length,
  );
  Object.assign(fields, input.fieldOverrides);
  // The date-control translator requests calendar projections for indexed inputs.
  // Translate these locally after it emits the format, using Planner's milestone metadata.
  const { milestoneDate: _milestoneDate, ...viewComputed } = computed;
  const scope = collectionViewSelection({
    index: await boardTicketIndex(ctx.storage),
    computed: viewComputed,
    fields,
    groups,
    filter: input.filter,
    sorts: input.sorts,
    searchFields: input.page?.searchFields ?? input.page?.fields ?? ["title", "id"],
    select: input.select ?? projectedFields(input, requested, fields),
    orderBy: [{ field: "position", direction: "asc" }],
    page: input.page,
  });
  Object.assign(computed, scope.computed);
  for (const [name, format] of Object.entries(scope.formats ?? {})) {
    if (format.field !== "milestoneDate") continue;
    delete scope.formats![name];
    const values = Object.fromEntries(
      metadata.deadlines.map(({ id, date }) => [id, formatViewDate(date, format) ?? null]),
    );
    computed[name] = {
      type: format.part === "text" ? "string" : "number",
      expression: activeMilestoneValue(values, null, state.deadline),
    };
  }
  scope.page = {
    limit: 100,
    offset: 0,
    fields: [],
    search: "",
    ...scope.page,
    revision: scope.page?.revision ?? before.revision,
  };
  scope.computed = computed;
  return {
    tags,
    statuses,
    workflow: usableWorkflowStatuses(workflow),
    computed,
    metadata,
    fields,
    scope,
    revision: before.revision,
  };
};
