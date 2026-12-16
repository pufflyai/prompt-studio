import {
  type CommandContext,
  defineCommand,
  type KanbanRendererQueryParams,
  params,
  type StoragePredicate,
} from "@pstdio/sdk/extensions";
import { tagsCollection } from "../data/collections";
import { ensureTicketStorage } from "../data/read-migrated-tickets";
import { seedDefaultStatuses } from "../data/seed";
import { ticketQuerySummary } from "../data/ticket-query-summary";
import { tagValueIds } from "../data/ticket-tags";
import { ticketTagViewField, ticketViewComputedFields } from "../data/ticket-view-fields";
import { prepareTicketViewQuery } from "../data/ticket-view-selection";
import type { EpicQueryScope } from "../public-command-refs";

const scopeParams = {
  typeTagId: params.text(),
  epicOptionId: params.text({ required: true }),
  columnKeys: params.json<string[]>(),
  archived: params.json<boolean | "all" | "none">(),
  draft: params.json<boolean | "all">(),
};

const prepareScope = async (ctx: CommandContext, input: EpicQueryScope) => {
  await ensureTicketStorage(ctx);
  const [statuses, storedTag] = await Promise.all([
    seedDefaultStatuses(ctx.storage),
    tagsCollection(ctx.storage).read(input.typeTagId ?? "default-type"),
  ]);
  const statusIds = statuses.map((status) => status.id);
  const visibility: StoragePredicate[] = [];
  for (const field of ["draft", "archived"] as const) {
    if (input[field] !== "all") visibility.push({ field, op: input[field] === true ? "eq" : "ne", value: true });
  }
  if (input.archived === "none") visibility.push({ field: "id", op: "in", value: [] });
  const tag = storedTag?.value;
  const type = tag && ticketTagViewField(tag);
  const computed = type && { laneTicketType: type };
  let typed: StoragePredicate = { field: "id", op: "in", value: [] };
  if (type) {
    typed =
      type.type === "string"
        ? { field: "laneTicketType", op: "eq", value: input.epicOptionId }
        : { field: "laneTicketType", op: "overlaps", value: [input.epicOptionId] };
  }
  const epic: StoragePredicate[] = [...visibility, typed];
  const unassignedColumn = input.columnKeys?.findLast((key) => !statusIds.includes(key));
  if (input.columnKeys) {
    const any: StoragePredicate[] = [
      { field: "statusId", op: "in", value: input.columnKeys.filter((key) => statusIds.includes(key)) },
    ];
    if (unassignedColumn) any.push({ not: { field: "statusId", op: "in", value: statusIds } });
    epic.push({ any });
  }
  return { statusIds, visibility, typed, epic, unassignedColumn, computed };
};

export const queryEpicRowsCommand = defineCommand({
  id: "query-epic-rows",
  title: "Query epic rows",
  params: {
    ...scopeParams,
    sorts: params.json<KanbanRendererQueryParams["sorts"]>(),
    limit: params.number(),
    rowId: params.text(),
    cursor: params.text(),
    revision: params.text(),
  },
  async run(ctx, input) {
    const { epic, statusIds, unassignedColumn, computed } = await prepareScope(ctx, input);
    const sorted =
      !input.rowId && input.sorts?.length ? await prepareTicketViewQuery(ctx, { sorts: input.sorts }) : undefined;
    if (input.rowId) epic.push({ field: "id", op: "eq", value: input.rowId });
    const scope = sorted?.scope;
    const page = await ctx.storage.records.query({
      index: "ticket-view",
      where: { all: epic },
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
    };
  },
});

export const readEpicDetailsCommand = defineCommand({
  id: "read-epic-details",
  title: "Read epic details",
  params: { ...scopeParams, id: params.text({ required: true }) },
  async run(ctx, input) {
    const { epic, visibility, typed, computed } = await prepareScope(ctx, input);
    const page = await ctx.storage.records.query({
      index: "ticket-view",
      computed,
      where: { all: [...epic, { field: "id", op: "eq", value: input.id }] },
      fields: ["id", "shorthand", "tags"],
      orderBy: [],
      limit: 1,
    });
    const ticket = page.records[0] && ticketQuerySummary(page.records[0].fields);
    if (!ticket) return null;
    const children = await ctx.storage.records.aggregate({
      index: "ticket-view",
      computed,
      where: { all: [...visibility, { field: "parentId", op: "eq", value: input.id }, { not: typed }] },
    });
    if (children.revision !== page.revision) throw new Error("Query revision is stale; restart the query");
    return {
      shorthand: ticket.shorthand,
      type: input.epicOptionId,
      priority: tagValueIds(ticket.tags?.["default-priority"]),
      linkedTicketCount: children.count,
    };
  },
});
