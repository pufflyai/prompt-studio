import { describe, expect, test } from "bun:test";
import { withTitleField } from "../collection-view/collection-view-fields";
import { buildKanbanBoardColumns, narrowKanbanRows } from "./kanban-renderer-board-columns";
import { DEFAULT_KANBAN_RENDERER_SETTINGS, type KanbanRendererRow } from "./types";

const rows: KanbanRendererRow[] = [
  { id: "1", title: "Chat tables", attributes: { id: "PS-12" } },
  { id: "2", title: "Docs", attributes: { id: "PS-30" } },
  { id: "3", title: "Chat scroll", attributes: { id: "PS-31" } },
];
const narrow = (search: string, viewMode: "board" | "list") =>
  narrowKanbanRows({
    rows,
    filter: { conjunction: "and", rules: [] },
    fields: withTitleField([]),
    attributes: [],
    settings: { ...DEFAULT_KANBAN_RENDERER_SETTINGS, viewMode, columnGrouping: "none", displayProperties: [] },
    search,
  });

describe("narrowing board rows", () => {
  test("lists find rows by the short id they always show", () => {
    expect(narrow("PS-3", "list").visibleRows.map((row) => row.id)).toEqual(["2", "3"]);
    expect(narrow("PS-3", "board").visibleRows).toEqual([]);
  });

  test("a board without columns counts every row the filter keeps", () => {
    const { visibleRows, columnTotals } = narrow("chat", "board");
    expect(visibleRows).toHaveLength(2);
    expect([...columnTotals.values()]).toEqual([3]);
  });
});

test("a failed board badge edit reports once and consumes the rejection", async () => {
  const error = new Error("Cannot update status");
  const reports: unknown[] = [];
  const columns = buildKanbanBoardColumns({
    grouped: [{ key: "todo", label: "Todo", rows, subgroups: [] }],
    settings: DEFAULT_KANBAN_RENDERER_SETTINGS,
    sorts: [],
    fields: withTitleField([]),
    attributes: [],
    search: "",
    onAttributeChange: async () => {
      throw error;
    },
    onActionError: (error, action) => reports.push({ error, action }),
  });
  await columns[0]!.items[0]!.cardProps.onBadgeChange!("status", "done");
  expect(reports).toEqual([{ error, action: "Update attribute" }]);
});

test("multi-select row groups show each membership while column totals count unique rows", () => {
  const row = rows[0];
  const [column] = buildKanbanBoardColumns({
    grouped: [
      {
        key: "todo",
        label: "Todo",
        rows: [row],
        subgroups: [
          { key: "api", label: "API", rows: [row] },
          { key: "web", label: "Web", rows: [row] },
        ],
      },
    ],
    settings: DEFAULT_KANBAN_RENDERER_SETTINGS,
    sorts: [],
    fields: withTitleField([]),
    attributes: [],
    search: "",
  });
  expect(column.groups!.map((group) => group.items.length)).toEqual([1, 1]);
  expect(column.items).toHaveLength(1);
});

test("provider-filtered rows do not search missing projected fields again", () => {
  const result = narrowKanbanRows({
    rows,
    providerFiltered: true,
    filter: { conjunction: "and", rules: [] },
    fields: withTitleField([]),
    attributes: [],
    settings: DEFAULT_KANBAN_RENDERER_SETTINGS,
    search: "provider matched hidden text",
  });
  expect(result.visibleRows).toEqual(rows);
});

test("a lane can narrow a field that the view filter does not expose", () => {
  const fields = withTitleField([{ id: "parent", label: "Parent", type: { kind: "string" }, filterable: false }]);
  const result = narrowKanbanRows({
    rows: rows.map((row) => ({ ...row, attributes: { parent: row.id } })),
    fields,
    attributes: fields,
    search: "",
    settings: { ...DEFAULT_KANBAN_RENDERER_SETTINGS, columnGrouping: "none" },
    filter: { conjunction: "and", rules: [{ attributeId: "parent", condition: "is", value: "1" }] },
    laneRules: [{ attributeId: "parent", condition: "is", value: "2" }],
  });
  expect(result.visibleRows.map((row) => row.id)).toEqual(["2"]);
  expect([...result.columnTotals.values()]).toEqual([1]);
});

test("custom card content stays lazy and preserves row activation", () => {
  const calls: string[] = [];
  const columns = buildKanbanBoardColumns({
    grouped: [{ key: "todo", label: "To do", rows, subgroups: [] }],
    settings: DEFAULT_KANBAN_RENDERER_SETTINGS,
    sorts: [],
    fields: withTitleField([]),
    attributes: [],
    search: "",
    renderCard: (row, body) => {
      calls.push(row.id);
      return body;
    },
    onRowClick: (row) => calls.push(row.title),
  });
  const card = columns[0]!.items[0]!.cardProps;
  expect(calls).toEqual([]);
  expect(card.renderContent!("Original", { heading: null, title: "Original", properties: null })).toBe("Original");
  card.onClick!();
  expect(calls).toEqual([rows[0]!.id, rows[0]!.title]);
});
