import {
  type CommandContext,
  commandRef,
  defineCommand,
  defineExtension,
  params,
  type ViewFilterRule,
  type ViewSort,
} from "@pstdio/sdk/extensions";

const planner = commandRef.forExtension({ publisher: "pstdio", name: "planner" });
const readTags = planner<Record<string, never>, { tags: { id: string; options: { id: string; name: string }[] }[] }>(
  "ticket-tag.read",
);
type LaneScope = { tagId: string; optionId: string; columnKeys: string[] };
const readRows = planner<
  LaneScope & { limit: number; cursor?: string; revision?: string; rowId?: string; sorts?: ViewSort[] },
  {
    rows: { id: string; title: string; columnKey: string }[];
    nextCursor: string | null;
    revision: string;
    baseRule?: ViewFilterRule;
  }
>("query-ticket-lane-rows");
const readDetails = planner<LaneScope & { id: string }, { linkedTicketCount: number } | null>(
  "read-ticket-lane-details",
);

const scopeParams = {
  projectId: params.text({ required: true }),
  viewId: params.text({ required: true }),
  columnKeys: params.json<string[], { required: true }>({ required: true }),
  filter: params.json(),
  sorts: params.json<ViewSort[]>(),
};

const readLaneTag = async (ctx: Pick<CommandContext, "commands">) => {
  const result = await ctx.commands.execute(readTags, { params: {} });
  if (!result.ok) throw new Error(result.reason);
  const tag = result.value.tags.find(({ name }) => name === "Planning level");
  const option = tag?.options.find(({ name }) => name === "Initiative");
  if (!tag || !option) throw new Error("The fixture project needs a Planning level tag with an Initiative option.");
  return { tagId: tag.id, optionId: option.id };
};

const query = defineCommand({
  id: "lane",
  title: "Read the fixture lane",
  readOnly: true,
  params: { ...scopeParams, limit: params.number({ required: true }), rowId: params.text(), cursor: params.text() },
  async run(ctx, { columnKeys, limit, cursor, rowId, sorts }) {
    const tag = await readLaneTag(ctx);
    const continuation = (cursor ? JSON.parse(cursor) : {}) as { cursor?: string; revision?: string };
    const response = await ctx.commands.execute(readRows, {
      params: { ...tag, columnKeys, limit, rowId, sorts, ...continuation },
    });
    if (!response.ok) throw new Error(response.reason);
    const page = response.value;
    return {
      rows: page.rows.map((row) => ({ ...row, rule: { attributeId: "parentId", condition: "is", value: row.id } })),
      baseRule: page.baseRule,
      nextCursor: page.nextCursor ? JSON.stringify({ cursor: page.nextCursor, revision: page.revision }) : null,
    };
  },
});

const disclosure = defineCommand({
  id: "details",
  title: "Read fixture lane details",
  readOnly: true,
  params: { ...scopeParams, rowId: params.text({ required: true }) },
  async run(ctx, { columnKeys, rowId }) {
    const tag = await readLaneTag(ctx);
    const result = await ctx.commands.execute(readDetails, { params: { ...tag, columnKeys, id: rowId } });
    if (!result.ok) throw new Error(result.reason);
    return result.value
      ? { fields: [{ label: "Linked tickets", value: String(result.value.linkedTicketCount) }] }
      : null;
  },
});

const fixture = {
  commands: [query, disclosure],
  boardLanes: [
    {
      target: { kind: "view", extensionId: "pstdio.planner", id: "tickets" },
      columnGrouping: "status",
      query: query.ref,
      disclosure: disclosure.ref,
      refreshEvents: [{ extensionId: "pstdio.planner", id: "tickets.changed" }],
    },
  ],
} as const;

export default defineExtension(fixture);
