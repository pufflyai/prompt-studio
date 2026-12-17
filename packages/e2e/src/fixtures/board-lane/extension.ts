import {
  type CommandContext,
  commandRef,
  defineCommand,
  defineExtension,
  eventRef,
  params,
  type ViewFilterRule,
  type ViewSort,
} from "@pstdio/sdk/extensions";

const planner = commandRef.forExtension({ publisher: "pstdio", name: "planner" });
type LaneScope = { tagId: string; optionId: string; columnKeys: string[]; archived: "all"; draft: "all" };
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

const readLaneTag = async ({ settings }: Pick<CommandContext, "settings">) => {
  const { tagId, optionId } = await settings.all();
  return typeof tagId === "string" && typeof optionId === "string" ? { tagId, optionId } : null;
};

const query = defineCommand({
  id: "lane",
  title: "Read the fixture lane",
  readOnly: true,
  params: { ...scopeParams, limit: params.number({ required: true }), rowId: params.text(), cursor: params.text() },
  async run(ctx, { columnKeys, limit, cursor, rowId, sorts }) {
    const tag = await readLaneTag(ctx);
    if (!tag) return { rows: [], nextCursor: null };

    const continuation = (cursor ? JSON.parse(cursor) : {}) as { cursor?: string; revision?: string };
    const response = await ctx.commands.execute(readRows, {
      params: { ...tag, columnKeys, archived: "all", draft: "all", limit, rowId, sorts, ...continuation },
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
    if (!tag) return null;

    const result = await ctx.commands.execute(readDetails, {
      params: { ...tag, columnKeys, archived: "all", draft: "all", id: rowId },
    });
    if (!result.ok) throw new Error(result.reason);
    return result.value
      ? { fields: [{ label: "Linked tickets", value: String(result.value.linkedTicketCount) }] }
      : null;
  },
});

const fixture = {
  settings: {
    properties: {
      tagId: { type: "string", scope: "project" },
      optionId: { type: "string", scope: "project" },
    },
  },
  commands: [query, disclosure],
  boardLanes: [
    {
      target: { kind: "view", extensionId: "pstdio.planner", id: "tickets" },
      columnGrouping: "status",
      query: query.ref,
      disclosure: disclosure.ref,
      refreshEvents: [eventRef({ extensionId: "pstdio.planner", id: "tickets.changed" })],
    },
  ],
} as const;

export default defineExtension(fixture);
