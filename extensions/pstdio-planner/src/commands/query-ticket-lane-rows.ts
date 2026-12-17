import {
  type CommandContext,
  defineCommand,
  type KanbanRendererQueryParams,
  l10n,
  params,
  type StoragePredicate,
} from "@pstdio/sdk/extensions";
import { tagsCollection } from "../data/collections";
import { ticketTagAttributeId } from "../data/mappers";
import { ensureTicketStorage } from "../data/read-migrated-tickets";
import { seedDefaultStatuses } from "../data/seed";
import { ticketQuerySummary } from "../data/ticket-query-summary";
import { tagValueIds } from "../data/ticket-tags";
import { ticketTagViewField, ticketViewComputedFields } from "../data/ticket-view-fields";
import { prepareTicketViewQuery } from "../data/ticket-view-selection";
import type { TicketLaneQueryScope } from "../public-command-refs";

const scopeParams = {
  tagId: params.text({ label: l10n("params.ticketLane.tagId", "Tag"), required: true }),
  optionId: params.text({ label: l10n("params.ticketLane.optionId", "Tag option"), required: true }),
  columnKeys: params.json<string[]>(),
  archived: params.json<boolean | "all" | "none">(),
  draft: params.json<boolean | "all">(),
};

const prepareScope = async (ctx: CommandContext, input: TicketLaneQueryScope) => {
  await ensureTicketStorage(ctx);
  const [statuses, storedTag] = await Promise.all([
    seedDefaultStatuses(ctx.storage),
    tagsCollection(ctx.storage).read(input.tagId),
  ]);
  const statusIds = statuses.map((status) => status.id);
  const visibility: StoragePredicate[] = [];
  for (const field of ["draft", "archived"] as const) {
    if (input[field] !== "all") visibility.push({ field, op: input[field] === true ? "eq" : "ne", value: true });
  }
  if (input.archived === "none") visibility.push({ field: "id", op: "in", value: [] });
  const stored = storedTag?.value;
  const tag = stored?.options.some(({ id }) => id === input.optionId) ? stored : undefined;
  const baseRule = tag && {
    attributeId: ticketTagAttributeId(tag),
    condition: "has-none-of" as const,
    value: [input.optionId],
  };
  const field = tag && ticketTagViewField(tag);
  const computed = field && { laneTag: field };
  let matchesLane: StoragePredicate = { field: "id", op: "in", value: [] };
  if (field) {
    matchesLane =
      field.type === "string"
        ? { field: "laneTag", op: "eq", value: input.optionId }
        : { field: "laneTag", op: "overlaps", value: [input.optionId] };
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
  return { statusIds, visibility, matchesLane, eligible, unassignedColumn, computed, baseRule };
};

export const queryTicketLaneRowsCommand = defineCommand({
  id: "query-ticket-lane-rows",
  title: l10n("commands.queryTicketLaneRows.title", "Query ticket lane rows"),
  params: {
    ...scopeParams,
    sorts: params.json<KanbanRendererQueryParams["sorts"]>(),
    limit: params.number(),
    rowId: params.text(),
    cursor: params.text(),
    revision: params.text(),
  },
  async run(ctx, input) {
    const { eligible, statusIds, unassignedColumn, computed, baseRule } = await prepareScope(ctx, input);
    const sorted =
      !input.rowId && input.sorts?.length ? await prepareTicketViewQuery(ctx, { sorts: input.sorts }) : undefined;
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
      revision: input.rowId ? undefined : (input.revision ?? sorted?.revision),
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
});

export const readTicketLaneDetailsCommand = defineCommand({
  id: "read-ticket-lane-details",
  title: l10n("commands.readTicketLaneDetails.title", "Read ticket lane details"),
  params: {
    ...scopeParams,
    id: params.text({ label: l10n("params.ticketLane.id", "Parent ticket ID"), required: true }),
  },
  async run(ctx, input) {
    const { eligible, visibility, matchesLane, computed } = await prepareScope(ctx, input);
    const page = await ctx.storage.records.query({
      index: "ticket-view",
      computed,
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
      where: { all: [...visibility, { field: "parentId", op: "eq", value: input.id }, { not: matchesLane }] },
    });
    if (children.revision !== page.revision) throw new Error("Query revision is stale; restart the query");
    return {
      shorthand: ticket.shorthand,
      optionId: input.optionId,
      priority: tagValueIds(ticket.tags?.["default-priority"]),
      linkedTicketCount: children.count,
    };
  },
});
