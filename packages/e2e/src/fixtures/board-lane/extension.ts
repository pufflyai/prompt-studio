import {
  type CommandContext,
  commandRef,
  defineCommand,
  defineExtension,
  params,
  type ViewSort,
} from "@pstdio/sdk/extensions";

const planner = commandRef.forExtension({ publisher: "pstdio", name: "planner" });
const readTags = planner<Record<string, never>, { tags: { id: string; options: { id: string; name: string }[] }[] }>(
  "ticket-tag.read",
);
type EpicScope = { epicOptionId: string; columnKeys: string[] };
const readRows = planner<
  EpicScope & { limit: number; cursor?: string; revision?: string; rowId?: string; sorts?: ViewSort[] },
  { rows: { id: string; title: string; columnKey: string }[]; nextCursor: string | null; revision: string }
>("query-epic-rows");
const readDetails = planner<EpicScope & { id: string }, { linkedTicketCount: number } | null>("read-epic-details");

const scopeParams = {
  projectId: params.text({ required: true }),
  viewId: params.text({ required: true }),
  columnKeys: params.json<string[], { required: true }>({ required: true }),
  filter: params.json(),
  sorts: params.json<ViewSort[]>(),
};

const readEpicOption = async (ctx: Pick<CommandContext, "commands">) => {
  const result = await ctx.commands.execute(readTags, { params: {} });
  if (!result.ok) throw new Error(result.reason);
  const option = result.value.tags.find(({ id }) => id === "default-type")?.options.find(({ name }) => name === "Epic");
  if (!option) throw new Error("The fixture project needs an Epic option.");
  return option.id;
};

const query = defineCommand({
  id: "lane",
  title: "Read the fixture lane",
  readOnly: true,
  params: { ...scopeParams, limit: params.number({ required: true }), rowId: params.text(), cursor: params.text() },
  async run(ctx, { columnKeys, limit, cursor, rowId, sorts }) {
    const epicOptionId = await readEpicOption(ctx);
    const continuation = (cursor ? JSON.parse(cursor) : {}) as { cursor?: string; revision?: string };
    const response = await ctx.commands.execute(readRows, {
      params: { columnKeys, epicOptionId, limit, rowId, sorts, ...continuation },
    });
    if (!response.ok) throw new Error(response.reason);
    const page = response.value;
    return {
      rows: page.rows.map((row) => ({ ...row, rule: { attributeId: "parentId", condition: "is", value: row.id } })),
      baseRule: { attributeId: "type", condition: "has-none-of", value: [epicOptionId] },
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
    const epicOptionId = await readEpicOption(ctx);
    const result = await ctx.commands.execute(readDetails, { params: { columnKeys, epicOptionId, id: rowId } });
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
