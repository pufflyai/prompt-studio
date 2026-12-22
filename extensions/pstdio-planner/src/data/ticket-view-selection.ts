import { collectionViewSelection, formatViewDate } from "@pstdio/sdk/data";
import type { CollectionPageRequest, ExtensionContextBase, ViewFilterGroup, ViewSort } from "@pstdio/sdk/extensions";
import { readMilestones } from "../milestones/store";
import { sortedBySortOrder } from "../utils/sort";
import { indexedTags } from "./definition-query";
import { ensureTicketStorage } from "./read-migrated-tickets";
import { ensureDefaultTags, seedDefaultStatuses } from "./seed";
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
  select: string[];
}
const filterFields = (filter?: ViewFilterGroup): string[] =>
  filter ? [...filter.rules.map(({ attributeId }) => attributeId), ...(filter.groups ?? []).flatMap(filterFields)] : [];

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

export const indexedTicketViewQuery = async (
  ctx: TicketQueryContext,
  statuses: StoredStatus[],
  input: TicketSelection,
) => {
  const workflow = await readWorkflowStatuses(ctx, statuses);
  const before = await ctx.storage.records.query({ index: "ticket-view", fields: [], limit: 0, orderBy: [] });
  const [definitions, state] = await Promise.all([
    indexedTags(ctx.storage),
    ticketViewState(ctx.storage, usableWorkflowStatuses(workflow)),
  ]);
  const tags = sortedBySortOrder(definitions);
  const { computed, metadata } = state;
  const groups = input.groups ?? [];
  const requested = new Set([
    ...input.select,
    ...filterFields(input.filter),
    ...groups,
    ...(input.sorts ?? []).map(({ attributeId }) => attributeId),
    ...(input.page?.search ? (input.page.searchFields ?? input.page.fields) : []),
  ]);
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
    select: input.select,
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
      expression: activeMilestoneValue(values, null),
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
