import {
  type CommandContext,
  defineCommand,
  l10n,
  params,
  type StoragePredicate,
  type ViewSort,
} from "@pstdio/sdk/extensions";
import { tagsCollection } from "../data/collections";
import { indexedStatuses, indexedTags } from "../data/definition-query";
import { readStableTicketPage } from "../data/read-ticket-page";
import { DEFAULT_STATUSES } from "../data/seed";
import { ticketHierarchyFields } from "../data/ticket-hierarchy-fields";
import { ticketQuerySummary } from "../data/ticket-query-summary";
import { tagValueIds, ticketTagAttributeId } from "../data/ticket-tags";
import { ticketTagViewField, ticketViewComputedFields } from "../data/ticket-view-fields";
import { indexedTicketViewQuery } from "../data/ticket-view-selection";
import type { TicketLaneQueryScope } from "../public-command-refs";

const scopeParams = {
  tagId: params.text({ label: l10n("params.ticketLane.tagId", "Tag") }),
  optionId: params.text({ label: l10n("params.ticketLane.optionId", "Tag option") }),
  columnKeys: params.json<string[]>(),
  archived: params.json<boolean | "all" | "none">(),
  draft: params.json<boolean | "all">(),
};

const ticketVisibility = (input: TicketLaneQueryScope) => {
  const visibility: StoragePredicate[] = [];
  for (const field of ["draft", "archived"] as const) {
    if (input[field] !== "all") visibility.push({ field, op: input[field] === true ? "eq" : "ne", value: true });
  }
  if (input.archived === "none") visibility.push({ field: "id", op: "in", value: [] });
  return visibility;
};

const laneTag = async (ctx: CommandContext, { tagId, optionId }: TicketLaneQueryScope) => {
  if (tagId) return (await tagsCollection(ctx.storage).read(tagId))?.value;
  if (!optionId) return;
  const tags = await indexedTags(ctx.storage);
  return tags.find((tag) => tag.options.some((option) => option.id === optionId));
};

const prepareScope = async (ctx: CommandContext, input: TicketLaneQueryScope, pinned?: string) => {
  // A tag or status change during preparation must invalidate this page too.
  const revision =
    pinned ?? (await ctx.storage.records.query({ index: "ticket-view", fields: [], orderBy: [], limit: 0 })).revision;
  const [statuses, stored] = await Promise.all([indexedStatuses(ctx.storage), laneTag(ctx, input)]);
  const statusIds = (statuses.length ? statuses : DEFAULT_STATUSES).map((status) => status.id);
  const visibility = ticketVisibility(input);
  const option = stored?.options.find(({ id }) => id === input.optionId);
  const baseRule = stored &&
    option && {
      attributeId: ticketTagAttributeId(stored),
      condition: "has-none-of" as const,
      value: [option.id],
    };
  const field = stored && option && ticketTagViewField(stored);
  const computed = field && { laneTag: field };
  let matchesLane: StoragePredicate = { field: "id", op: "in", value: [] };
  if (!input.tagId && !input.optionId) {
    matchesLane = {
      exists: {
        index: "ticket-view",
        on: [{ sourceField: "id", relatedField: "parentId" }],
        where: { all: visibility },
      },
    };
  } else if (field && option) {
    matchesLane =
      field.type === "string"
        ? { field: "laneTag", op: "eq", value: option.id }
        : { field: "laneTag", op: "overlaps", value: [option.id] };
  }
  const eligible: StoragePredicate[] = [...visibility, matchesLane];
  const unassignedColumn = input.columnKeys?.findLast((key) => !statusIds.includes(key));
  if (input.columnKeys) {
    const any: StoragePredicate[] = [
      { field: "statusId", op: "in", value: input.columnKeys.filter((key) => statusIds.includes(key)) },
    ];
    if (unassignedColumn) any.push({ not: { field: "statusId", op: "in", value: statusIds } });
    eligible.push({ any });
  }
  return { revision, statuses, statusIds, visibility, matchesLane, eligible, unassignedColumn, computed, baseRule };
};

export const queryTicketLaneRowsCommand = defineCommand({
  id: "query-ticket-lane-rows",
  title: l10n("commands.queryTicketLaneRows.title", "Query ticket lane rows"),
  params: {
    ...scopeParams,
    sorts: params.json<ViewSort[]>(),
    limit: params.number(),
    rowId: params.text(),
    cursor: params.text(),
    revision: params.text(),
  },
  async run(ctx, input) {
    return readStableTicketPage(
      Boolean(input.cursor || input.revision),
      async () => {
        const { revision, eligible, statuses, statusIds, unassignedColumn, computed, baseRule } = await prepareScope(
          ctx,
          input,
          input.revision,
        );
        const sorted =
          !input.rowId && input.sorts?.length
            ? await indexedTicketViewQuery(ctx, statuses, {
                sorts: input.sorts,
                select: [],
                fieldOverrides: ticketHierarchyFields,
              })
            : undefined;
        if (input.rowId) eligible.push({ field: "id", op: "eq", value: input.rowId });
        const scope = sorted?.scope;
        const page = await ctx.storage.records.query({
          index: "ticket-view",
          where: { all: eligible },
          fields: ["id", "title", "statusId"],
          orderBy: scope?.orderBy ?? [{ field: "position", direction: "asc" }],
          computed: { ...computed, ...(scope && ticketViewComputedFields(scope.computed ?? {}, [scope.orderBy])) },
          textOrder: scope?.textOrder,
          formats: scope?.formats,
          limit: input.rowId ? 1 : Math.max(1, Math.min(input.limit ?? 50, 100)),
          cursor: input.rowId ? undefined : input.cursor,
          revision,
        });
        return {
          rows: page.records.map(({ fields }) => ({
            id: String(fields.id),
            title: String(fields.title),
            columnKey: statusIds.includes(String(fields.statusId))
              ? String(fields.statusId)
              : (unassignedColumn ?? "No status"),
          })),
          nextCursor: input.rowId ? null : page.cursor,
          revision: page.revision,
          baseRule,
        };
      },
      ctx.signal,
    );
  },
});

export const readTicketLaneDetailsCommand = defineCommand({
  id: "read-ticket-lane-details",
  title: l10n("commands.readTicketLaneDetails.title", "Read ticket lane details"),
  params: {
    ...scopeParams,
    id: params.text({ label: l10n("params.ticketLane.id", "Parent ticket ID"), required: true }),
  },
  async run(ctx, input) {
    return readStableTicketPage(
      false,
      async () => {
        const { revision, eligible, visibility, matchesLane, computed } = await prepareScope(ctx, input);
        const page = await ctx.storage.records.query({
          index: "ticket-view",
          computed,
          revision,
          where: { all: [...eligible, { field: "id", op: "eq", value: input.id }] },
          fields: ["id", "shorthand", "tags"],
          orderBy: [],
          limit: 1,
        });
        const ticket = page.records[0] && ticketQuerySummary(page.records[0].fields);
        if (!ticket) return null;
        const children = await ctx.storage.records.aggregate({
          index: "ticket-view",
          computed,
          where: {
            all: [
              ...visibility,
              { field: "parentId", op: "eq", value: input.id },
              ...(input.optionId ? [{ not: matchesLane }] : []),
            ],
          },
        });
        if (children.revision !== page.revision) throw new Error("Query revision is stale; restart the query");
        return {
          shorthand: ticket.shorthand,
          optionId: input.optionId,
          priority: tagValueIds(ticket.tags?.["default-priority"]),
          linkedTicketCount: children.count,
        };
      },
      ctx.signal,
    );
  },
});
