import { describe, expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import type { KanbanRendererMove, ViewSort } from "@pstdio/sdk/extensions";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "@/theme";
import { acceptedDropTarget } from "./board-drop";
import type { KanbanRendererBoardColumn } from "./kanban-renderer-board";
import { BoardColumnCards } from "./kanban-renderer-board-column";
import { groupRows } from "./kanban-renderer-grouping";
import { buildKanbanRendererListItems } from "./kanban-renderer-list-items";
import type { AttributeDescriptor, KanbanRendererRow, KanbanRendererSettings } from "./types";
import { NO_GROUPING } from "./types";

const byTitle: ViewSort[] = [{ field: "title", direction: "asc" }];
const todo = JSON.stringify(["[null]", "todo"]);
const done = JSON.stringify(["[null]", "done"]);
const dragged = { id: "card-1", cell: todo };

describe("board drop targets", () => {
  test("a sorted column ignores drops that would only reorder its cards", () => {
    expect(acceptedDropTarget({ cell: todo, beforeItemId: "card-2" }, dragged, false)).toBeUndefined();
    expect(acceptedDropTarget({ cell: todo }, dragged, false)).toBeUndefined();
    expect(
      acceptedDropTarget({ cell: todo, targetGroupKey: "high" }, { ...dragged, groupKey: "high" }, false),
    ).toBeUndefined();
  });

  test("a sorted board still accepts moves to another column, lane or group, without an insertion point", () => {
    expect(acceptedDropTarget({ cell: done, beforeItemId: "card-9" }, dragged, false)).toEqual({
      cell: done,
      beforeItemId: undefined,
    });
    const otherLane = JSON.stringify(['["v1"]', "todo"]);
    expect(acceptedDropTarget({ cell: otherLane }, dragged, false)).toEqual({
      cell: otherLane,
      beforeItemId: undefined,
    });
    expect(acceptedDropTarget({ cell: todo, targetGroupKey: "low" }, { ...dragged, groupKey: "high" }, false)).toEqual({
      cell: todo,
      targetGroupKey: "low",
      beforeItemId: undefined,
    });
  });

  test("a manually ordered column accepts reordering within itself", () => {
    expect(acceptedDropTarget({ cell: todo, beforeItemId: "card-2" }, dragged, true)).toEqual({
      cell: todo,
      beforeItemId: "card-2",
    });
    expect(acceptedDropTarget({ cell: todo, beforeItemId: "card-1" }, dragged, true)).toBeUndefined();
  });
});

const column: KanbanRendererBoardColumn = {
  id: "todo",
  label: "To do",
  canCreate: false,
  actions: [],
  items: [{ id: "card-1", cardProps: { title: "Write spec", onClick: () => undefined } }],
};

const renderColumn = (manualOrder: boolean) =>
  renderToStaticMarkup(
    <ChakraProvider value={psTheme}>
      <BoardColumnCards
        loadedPage={0}
        column={column}
        selectedItemId={null}
        manualOrder={manualOrder}
        draggedKey={null}
        revealedItemId={null}
        onDragStart={() => () => undefined}
        onDragEnd={() => undefined}
      />
    </ChakraProvider>,
  );

describe("board card affordance", () => {
  test("sorted cards stay draggable to other columns but do not show the grab cursor", () => {
    const html = renderColumn(false);
    expect(html).toContain('draggable="true"');
    expect(html).not.toContain("cursor:grab");
    expect(html).toContain("cursor:pointer");
  });

  test("manually ordered cards show the grab cursor", () => {
    expect(renderColumn(true)).toContain("cursor:grab");
  });
});

const rows: KanbanRendererRow[] = [
  { id: "a", title: "Alpha", attributes: { status: "todo" } },
  { id: "b", title: "Beta", attributes: { status: "done" } },
];
const attributes: AttributeDescriptor[] = [
  {
    id: "status",
    label: "Status",
    type: {
      kind: "enum",
      options: [
        { value: "todo", label: "To do" },
        { value: "done", label: "Done" },
      ],
    },
    groupable: true,
  },
];
const settings = (columnGrouping: string): KanbanRendererSettings => ({
  viewMode: "list",
  columnGrouping,
  rowGrouping: NO_GROUPING,
  displayProperties: [],
});
const listItems = (columnGrouping: string, sorts: ViewSort[], onMove: (move: KanbanRendererMove) => void) =>
  buildKanbanRendererListItems({
    settings: settings(columnGrouping),
    sorts,
    search: "",
    visibleRows: rows,
    grouped: groupRows(rows, { attributes, columnGrouping, rowGrouping: NO_GROUPING }),
    attributes,
    onMove,
  });

describe("list row affordance", () => {
  test("an ungrouped sorted list has nowhere to drop a row, so rows are not draggable", () => {
    const items = listItems(NO_GROUPING, byTitle, () => undefined);
    expect(items.map((item) => [item.draggable, Boolean(item.onDropRow)])).toEqual([
      [false, false],
      [false, false],
    ]);
  });

  test("a grouped sorted list keeps rows draggable to another group without reordering", () => {
    const moves: KanbanRendererMove[] = [];
    const [todoGroup, doneGroup] = listItems("status", byTitle, (move) => moves.push(move));
    const row = todoGroup!.children![0]!;
    expect(row.draggable).toBe(true);
    expect(row.onDropRow).toBeUndefined();
    doneGroup!.onDropRow!("a");
    expect(moves).toEqual([{ rowId: "a", attributes: { status: "done" } }]);
  });

  test("an unsorted list keeps rows draggable and reorderable", () => {
    const [row] = listItems(NO_GROUPING, [], () => undefined);
    expect(row!.draggable).toBe(true);
    expect(row!.onDropRow).toBeDefined();
  });
});
