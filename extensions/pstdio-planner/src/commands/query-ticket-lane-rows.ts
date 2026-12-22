import {
  type CommandContext,
  defineCommand,
  type KanbanRendererQueryParams,
  l10n,
  params,
  type RecordModelCursor,
  type RecordModelReadAt,
  type RecordModelWindow,
} from "@pstdio/sdk/extensions";
import { tagsCollection } from "../data/collections";
import { readStatusDefinitions, readTagDefinitions } from "../data/definition-query";
import { ticketTagAttributeId } from "../data/mappers";
import { readStableTicketPage } from "../data/read-ticket-page";
import { DEFAULT_STATUSES } from "../data/seed";
import { boardRevision } from "../data/ticket-board-fields";
import { laneModel } from "../data/ticket-lane-model";
import { numberedSummaries } from "../data/ticket-query-summary";
import { isSingleSelectTicketTag, tagValueIds } from "../data/ticket-tags";
import type { TicketLaneQueryScope } from "../public-command-refs";

const scopeParams = {
  tagId: params.text({ label: l10n("params.ticketLane.tagId", "Tag") }),
  optionId: params.text({ label: l10n("params.ticketLane.optionId", "Tag option") }),
  columnKeys: params.json<string[]>(),
  archived: params.json<boolean | "all" | "none">(),
  draft: params.json<boolean | "all">(),
};

const laneTag = async (ctx: CommandContext, { tagId, optionId }: TicketLaneQueryScope) => {
  if (tagId) return tagsCollection(ctx.storage).get(tagId);
  if (!optionId) return;
  const tags = await readTagDefinitions(ctx.storage);
  return tags.find((tag) => tag.options.some((option) => option.id === optionId));
};

const flags = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, true]));
const prepareScope = async (ctx: CommandContext, input: TicketLaneQueryScope) => {
  const revision = await boardRevision(ctx);
  const [statuses, stored] = await Promise.all([readStatusDefinitions(ctx.storage), laneTag(ctx, input)]);
  const statusIds = (statuses.length ? statuses : DEFAULT_STATUSES).map((s) => s.id);
  const option = stored?.options.find((o) => o.id === input.optionId);
  const baseRule = stored &&
    option && { attributeId: ticketTagAttributeId(stored), condition: "has-none-of" as const, value: [option.id] };
  const unassignedColumn = input.columnKeys?.findLast((key) => !statusIds.includes(key));
  const scope = {
    draft: input.draft ?? false,
    archived: input.archived ?? false,
    statuses: flags(statusIds),
    columns: flags((input.columnKeys ?? []).filter((key) => statusIds.includes(key))),
    unknown: unassignedColumn !== undefined,
    allColumns: input.columnKeys === undefined,
    tag: stored?.id ?? "",
    valid: !!option,
    option: option?.id ?? "",
    single: !!stored && isSingleSelectTicketTag(stored),
    known: flags(stored?.options.map((o) => o.id) ?? []),
  };
  const { locale, timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const parameters = { scope, locale, viewer: { locale, timeZone } };
  const lane = input.optionId || input.tagId ? "tagged" : "parents";
  return { lane, parameters, revision, baseRule, unassignedColumn, statusIds };
};
type Lane = Awaited<ReturnType<typeof prepareScope>>;
type LaneInput = TicketLaneQueryScope & {
  cursor?: string;
  revision?: string;
  sorts?: KanbanRendererQueryParams["sorts"];
  rowId?: string;
  limit?: number;
};
const planName = (lane: string, input: LaneInput) => {
  if (input.rowId) return `${lane}-row`;
  const first = input.sorts?.[0];
  if (!first) return lane;
  const plan = `${lane}-${first.attributeId}-${first.direction}`;
  if (!Object.hasOwn(laneModel.plans, plan) || input.sorts!.length > 1)
    throw new Error("Unsupported Planner lane order");
  return plan;
};
const readLane = async <T>(
  ctx: CommandContext,
  input: LaneInput,
  fields: string[],
  read: (lane: Lane, page: RecordModelWindow, countChildren: (id: string) => Promise<number>) => Promise<T>,
) =>
  readStableTicketPage(
    Boolean(input.cursor || input.revision),
    async () => {
      const models = ctx.storage.records.readModels;
      const lane = await prepareScope(ctx, input);
      const at = input.revision as RecordModelReadAt | undefined;
      const options = { signal: ctx.signal };
      const prepared = await models.prepare({ bundle: laneModel.id, parameters: lane.parameters, at }, options);
      try {
        const { binding } = prepared;
        const { selection } = await models.select(
          { binding, plan: planName(lane.lane, input), at, args: input.rowId ? { id: input.rowId } : {} },
          options,
        );
        const page = await models.project(
          {
            selection,
            fields,
            limit: input.rowId ? 1 : Math.max(1, Math.min(input.limit ?? 50, 100)),
            after: input.rowId ? undefined : (input.cursor as RecordModelCursor | undefined),
          },
          options,
        );
        const result = await read(lane, page, async (id) => {
          const children = await models.select({ binding, plan: "children", args: { id }, at: page.at }, options);
          return (await models.summarize({ selection: children.selection, summary: "count" }, options)).count;
        });
        await models.validate({ at: lane.revision }, options);
        return result;
      } finally {
        await prepared.close();
      }
    },
    ctx.signal,
  );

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
    return readLane(
      ctx,
      input,
      ["logical", "title", "statusId"],
      async ({ statusIds, unassignedColumn, baseRule }, page) => ({
        rows: page.rows.map(({ fields }) => ({
          id: String(fields.logical),
          title: String(fields.title),
          columnKey: statusIds.includes(String(fields.statusId))
            ? String(fields.statusId)
            : (unassignedColumn ?? "No status"),
        })),
        nextCursor: input.rowId ? null : (page.after ?? null),
        revision: page.at,
        baseRule,
      }),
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
    return readLane(ctx, { ...input, rowId: input.id }, ["logical", "tags"], async (_, page, count) => {
      const [ticket] = await numberedSummaries(ctx, page.rows);
      if (!ticket) return null;
      return {
        shorthand: ticket.shorthand,
        optionId: input.optionId,
        priority: tagValueIds(ticket.tags?.["default-priority"]),
        linkedTicketCount: await count(input.id),
      };
    });
  },
});
