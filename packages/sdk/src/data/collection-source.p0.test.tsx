import { expect, test } from "bun:test";
import {
  collectionTableQuery,
  collectionViewQuery,
  DEFAULT_DATA_TABLE_SETTINGS,
  defineExtension,
  defineView,
} from "../extensions";
import { Kanban, Table } from "../extensions/components";
import { makeCommandContext } from "../testing/command-context";
import { createMemoryStorage } from "../testing/memory-storage";
import { defineCollectionSource } from "./index";

test("one source reads records without a view and feeds the same board and table definitions", async () => {
  const source = defineCollectionSource({
    index: {
      name: "items",
      collection: "items",
      fields: {
        key: { type: "string", derive: { kind: "collectionKey" } },
        name: { type: "string", path: ["name"] },
        phase: { type: "string", path: ["phase"] },
        body: { type: "string", path: ["body"] },
      },
    },
    idField: "key",
    titleField: "name",
    fields: { state: { field: "phase", kind: "string", sortable: true } },
  });
  const ctx = makeCommandContext({ storage: createMemoryStorage(), params: {} });
  await ctx.storage.records.defineIndexes([source.index]);
  const items = ctx.storage.collection("items");
  for (const [key, phase] of [
    ["a", "done"],
    ["b", "open"],
    ["c", "open"],
  ]) {
    await items.put(key, { name: key.toUpperCase(), phase, body: "unselected" });
  }
  const input = {
    filter: { conjunction: "and" as const, rules: [{ attributeId: "state", condition: "is" as const, value: "open" }] },
    page: { fields: ["state"], limit: 1, offset: 0, search: "" },
  };
  const page = await source.read(ctx.storage, input);
  expect(page.records.map(({ fields }) => fields)).toEqual([{ key: "b", name: "B", phase: "open" }]);
  expect(page.page.filteredTotal).toBe(2);
  expect(page.page.cursor).toBeString();
  const next = await source.read(ctx.storage, {
    ...input,
    page: { ...input.page, cursor: page.page.cursor ?? undefined, offset: 1 },
  });
  expect(next.records[0].fields.key).toBe("c");
  const board = collectionViewQuery({
    ...source,
    resourceKind: "item",
    attributes: [{ id: "boardOnly", label: "Board only", type: { kind: "string" } }],
  });
  expect(source.fields).not.toHaveProperty("boardOnly");
  const table = collectionTableQuery({ ...source, columns: [{ id: "state", type: "string" }] });
  const extension = defineExtension({
    views: [
      defineView({ id: "board", title: "Board", body: { kind: "composed", render: () => <Kanban query={board} /> } }),
      defineView({ id: "table", title: "Table", body: { kind: "composed", render: () => <Table query={table} /> } }),
    ],
  });
  expect(extension.storageIndexes).toEqual([source.index]);
  expect(extension.views.map(({ body }) => "queryMode" in body && body.queryMode)).toEqual(["paged", "paged"]);
  expect(Object.keys(extension)).toEqual(["views", "storageIndexes"]);
  const cards = await board(ctx, {
    ...input,
    renderer: { rendererId: "board" },
    sorts: [],
    settings: { viewMode: "board", columnGrouping: "none", rowGrouping: "none", displayProperties: ["state"] },
  });
  const rows = await table(ctx, {
    ...input,
    renderer: { rendererId: "table" },
    sorts: [],
    settings: DEFAULT_DATA_TABLE_SETTINGS,
  });
  expect(cards.rows[0]).toMatchObject({ id: "b", title: "B", attributes: { state: "open" } });
  expect(rows.rows[0]).toMatchObject({ id: "b", values: { name: "B", state: "open" } });
  expect(cards.page).toEqual(page.page);
  expect(rows.page?.filteredTotal).toBe(page.page.filteredTotal);
  expect(await source.read(ctx.storage, input)).toEqual(page);
});
