import {
  type CollectionPageRequest,
  defineCommand,
  defineExtension,
  defineNavigationItem,
  definePage,
  defineView,
  params,
  workbenchModes,
} from "@pstdio/sdk/extensions";

import { pagedRows, queryFixturePage } from "./paged-collection-model";

export const createPagedCollectionFixture = (owner: string) => {
  const changed = { kind: "event", id: "changed" } as const;
  const select = defineCommand({
    id: "selection",
    title: "Use selected rows",
    params: { rowIds: params.json<string[], { required: true }>({ required: true }) },
    run: (_ctx, input) => input.rowIds,
  });
  const seed = defineCommand({
    id: "seed",
    title: "Seed paged rows",
    mutating: true,
    async run(ctx) {
      const edits = Array.from({ length: 250 }, (_, rank) => ({
        id: `row-${String(rank).padStart(4, "0")}`,
        kind: "row",
        replace: {
          title: `${owner} row ${String(rank).padStart(4, "0")}`,
          rank: Math.floor(rank / 2),
          status: rank % 2 ? "done" : "todo",
          owner,
          body: `OFF_PAGE_BODY_${owner}_${rank}_${"x".repeat(4096)}`,
        },
      }));
      return ctx.storage.records.commit({ operationId: "seed", edits });
    },
  });
  const change = defineCommand({
    id: "move",
    title: "Move paged row",
    mutating: true,
    params: { id: params.text({ required: true }), rank: params.number({ required: true }) },
    async run(ctx, input) {
      const id = input.id;
      const row = await ctx.storage.records.get(id);
      if (!row) throw new Error("Missing row");
      const outcome = await ctx.storage.records.commit({
        operationId: crypto.randomUUID(),
        localGuards: [{ id, at: row.at }],
        edits: [{ id, kind: "row", set: { "/rank": input.rank } }],
      });
      await ctx.events.emit(changed, {});
      return outcome;
    },
  });
  // Models a change arriving from another device: it commits without a view refresh event.
  const touch = defineCommand({
    id: "touch",
    title: "Change a paged row without notifying views",
    mutating: true,
    params: { id: params.text({ required: true }) },
    async run(ctx, input) {
      const id = input.id;
      const row = await ctx.storage.records.get(id);
      if (!row) throw new Error("Missing row");
      return ctx.storage.records.commit({
        operationId: crypto.randomUUID(),
        edits: [{ id, kind: "row", set: { "/body": crypto.randomUUID() } }],
      });
    },
  });
  const table = defineView({
    id: "table",
    title: `${owner} table`,
    body: {
      kind: "dataTable",
      queryMode: "paged",
      initialPageSize: 100,
      refreshEvents: [changed],
      selectionMode: "multiple",
      selectionActions: [{ id: "selection", label: "Use selected rows", command: select.ref }],
      columns: [
        { id: "title", label: "Title", type: "string" },
        { id: "rank", label: "Rank", type: "number" },
        { id: "status", label: "Status", type: "string", groupable: true },
      ],
      defaultSettings: { showStats: false },
      defaultSorts: [{ attributeId: "rank", direction: "asc" }],
      query: async (ctx, input) => {
        const result = await queryFixturePage(ctx, input);
        return { rows: result.records.map((row) => ({ id: row.id, values: row.fields })), page: result.page };
      },
    },
  });
  const board = defineView({
    id: "board",
    title: `${owner} board`,
    body: {
      kind: "kanban",
      queryMode: "paged",
      refreshEvents: [changed],
      attributes: [
        { id: "rank", label: "Rank", type: { kind: "number" }, sortable: true, displayable: true },
        {
          id: "status",
          label: "Status",
          type: {
            kind: "enum",
            options: [
              { value: "todo", label: "Todo" },
              { value: "done", label: "Done" },
            ],
          },
          groupable: true,
          filterable: true,
        },
      ],
      defaultSettings: {
        viewMode: "board",
        columnGrouping: "status",
        rowGrouping: "none",
        displayProperties: ["rank"],
      },
      defaultSorts: [{ attributeId: "status", direction: "asc" }],
      query: async (ctx, input) => {
        const result = await queryFixturePage(ctx, input);
        return {
          rows: result.records.map((row) => ({
            id: row.id,
            title: String(row.fields.title),
            attributes: row.fields,
          })),
          page: result.page,
        };
      },
    },
  });
  const pages = [table, board].map((view) =>
    definePage({
      id: view.id,
      title: view.title,
      path: view.id,
      mode: workbenchModes.project,
      main: { kind: "view", view: view.ref, cardinality: "one" },
      slots: [],
    }),
  );
  return defineExtension({
    storage: { kinds: { row: {} }, readModels: [pagedRows] },
    commands: [seed, change, touch, select],
    views: [table, board],
    pages,
    navigationItems: pages.map((page) =>
      defineNavigationItem({
        id: page.id,
        owner: workbenchModes.project,
        slot: "content",
        group: "Paged fixtures",
        label: page.title,
        action: { kind: "page", page: page.ref },
      }),
    ),
  });
};

export const initialFixturePage: CollectionPageRequest = {
  limit: 100,
  offset: 0,
  fields: ["title", "rank", "status"],
  search: "",
};

export const createDiscoveredColumnsFixture = () => {
  const views = [false, true].map((declared) =>
    defineView({
      id: declared ? "changed" : "discovered",
      title: declared ? "Changed columns" : "Discovered columns",
      body: {
        kind: "dataTable",
        queryMode: "paged",
        columns: declared ? [{ id: "old", label: "Old column" }] : undefined,
        defaultSettings: { showStats: false },
        query: (ctx, input) => ({
          columns: [{ id: "value", label: "Current column", type: "string" as const }],
          rows: [
            {
              id: "first",
              values: Object.fromEntries(
                input.page?.fields.includes("value") ? [["value", `${ctx.projectId} discovered field value`]] : [],
              ),
            },
          ],
          page: { revision: "columns-1", cursor: null, total: 1, filteredTotal: 1, groups: [] },
        }),
      },
    }),
  );
  const pages = views.map((view) =>
    definePage({
      id: view.id,
      title: view.title,
      path: view.id,
      mode: workbenchModes.project,
      main: { kind: "view", view: view.ref, cardinality: "one" },
      slots: [],
    }),
  );
  return defineExtension({
    views,
    pages,
    navigationItems: pages.map((page) =>
      defineNavigationItem({
        id: page.id,
        owner: workbenchModes.project,
        slot: "content",
        group: "Column fixtures",
        label: page.title,
        action: { kind: "page", page: page.ref },
      }),
    ),
  });
};
