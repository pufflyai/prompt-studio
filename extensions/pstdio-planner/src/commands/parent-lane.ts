import { filterCollectionRows } from "@pstdio/sdk/data";
import {
  type CommandContext,
  defineCommand,
  l10n,
  params,
  type ViewFilterGroup,
  type ViewSort,
} from "@pstdio/sdk/extensions";
import { previewTicketTags } from "../data/seed";
import { ticketBoard } from "../data/ticket-board";
import { plannerSchemaChanged, plannerTicketsChanged } from "../events";
import { sortedBySortOrder } from "../utils/sort";
import { queryTicketLaneRowsCommand, readTicketLaneDetailsCommand } from "./query-ticket-lane-rows";

export const parentLaneSetting = "tickets.parentLaneOption";

export const parentLaneOptions = defineCommand({
  readOnly: true,
  id: "parent-lane-options",
  title: l10n("commands.parentLaneOptions.title", "List parent lane options"),
  async run(ctx) {
    const tags = await previewTicketTags(ctx.storage);
    return tags.flatMap((tag) =>
      sortedBySortOrder(tag.options).map((option) => ({ id: option.id, label: `${tag.name} → ${option.name}` })),
    );
  },
});

const scopeParams = {
  projectId: params.text({ required: true }),
  viewId: params.text({ required: true }),
  columnKeys: params.json<string[], { required: true }>({ required: true }),
  filter: params.json<ViewFilterGroup>(),
  sorts: params.json<ViewSort[]>(),
};

// Card-only conditions (such as priority) must not remove a parent from the picker.
// In an OR group a matching child may satisfy either branch.
const archiveScope = (filter?: ViewFilterGroup) => {
  if (!filter) return "all" as const;
  const states = ["active", "archived"];

  const archiveRules = (group: ViewFilterGroup): ViewFilterGroup => ({
    ...group,
    rules: group.rules.map((rule) =>
      rule.attributeId === "archived" ? rule : { attributeId: "archived", condition: "is-not-empty" },
    ),
    groups: group.groups?.map(archiveRules),
  });
  const visible = filterCollectionRows(
    states,
    archiveRules(filter),
    { archived: { field: "archived", kind: "enum" } },
    (value) => value,
  );
  if (!visible.length) return "none" as const;
  if (visible.length === 2) return "all" as const;
  return visible[0] === "archived";
};

const laneScope = async (ctx: CommandContext, columnKeys: string[], filter?: ViewFilterGroup) => {
  const optionId = await ctx.settings.get(parentLaneSetting);
  const scope = { columnKeys, archived: archiveScope(filter), draft: "all" } as const;
  if (typeof optionId !== "string" || !optionId) return scope;
  return { ...scope, optionId };
};

export const queryParentLane = defineCommand({
  readOnly: true,
  id: "parent-lane",
  title: l10n("commands.queryTicketLaneRows.title", "Query ticket lane rows"),
  params: { ...scopeParams, limit: params.number({ required: true }), rowId: params.text(), cursor: params.text() },
  async run(ctx, { columnKeys, limit, cursor, rowId, sorts, filter }) {
    const scope = await laneScope(ctx, columnKeys, filter);
    const page = await queryTicketLaneRowsCommand.run(ctx, { ...scope, limit, cursor, rowId, sorts });
    if (!page) return { rows: [], nextCursor: null };
    return {
      rows: page.rows.map((row) => ({
        ...row,
        rule: { attributeId: "parentId", condition: "is" as const, value: row.id },
      })),
      baseRule: page.baseRule,
      nextCursor: page.nextCursor,
    };
  },
});

export const discloseParent = defineCommand({
  readOnly: true,
  id: "parent-lane-details",
  title: l10n("commands.readTicketLaneDetails.title", "Read ticket lane details"),
  params: { ...scopeParams, rowId: params.text({ required: true }) },
  async run(ctx, { columnKeys, rowId, filter }) {
    const scope = await laneScope(ctx, columnKeys, filter);
    const details = await readTicketLaneDetailsCommand.run(ctx, { ...scope, id: rowId });
    return details ? { fields: [{ label: "Sub-tickets", value: String(details.linkedTicketCount) }] } : null;
  },
});

export const parentLane = {
  target: { ...ticketBoard, extensionId: "pstdio.planner" },
  columnGrouping: "status",
  query: queryParentLane.ref,
  disclosure: discloseParent.ref,
  refreshEvents: [plannerTicketsChanged, plannerSchemaChanged],
} as const;

// A public read uses the same scoped selection as the private lane provider.
export const ticketParents = defineCommand({
  id: "tickets.parents",
  title: l10n("commands.queryTicketLaneRows.title", "Query ticket lane rows"),
  readOnly: true,
  params: {
    columnKeys: scopeParams.columnKeys,
    filter: scopeParams.filter,
    sorts: scopeParams.sorts,
    cursor: params.text(),
    revision: params.text(),
  },
  async run(ctx, { columnKeys, filter, ...rest }) {
    const scope = await laneScope(ctx, columnKeys, filter);
    return queryTicketLaneRowsCommand.run(ctx, { ...scope, ...rest, limit: 50 });
  },
});
