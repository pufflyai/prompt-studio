import { describe, expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import type { KanbanRendererMove, ViewSort } from "@pstdio/sdk/extensions";
import { act, type ReactTestInstance } from "react-test-renderer";
import { renderWithFocus } from "@/test-utils/keyboard";
import { psTheme } from "@/theme";
import { acceptedDropTarget } from "./board-drop";
import { KanbanRendererBoard, type KanbanRendererBoardColumn } from "./kanban-renderer-board";
import { groupRows } from "./kanban-renderer-grouping";
import { KanbanRendererList, type KanbanRendererListItem } from "./kanban-renderer-list";
import { buildKanbanRendererListItems } from "./kanban-renderer-list-items";
import type { AttributeDescriptor, KanbanRendererRow, KanbanRendererSettings } from "./types";
import { NO_GROUPING } from "./types";

const byTitle: ViewSort[] = [{ attributeId: "title", direction: "asc" }];

// Drag handlers read the hovered entry through `Element.closest`. The tests run without a DOM.
class HoveredElement {
  readonly entry: Record<string, string | undefined>;
  constructor(entry: Record<string, string | undefined>) {
    this.entry = entry;
  }
  closest() {
    return { dataset: this.entry };
  }
}

// A drag carries a copy of its source, which needs a document to build it in.
const dragSource = () => {
  const createElement = () => ({
    dataset: {},
    style: {},
    setAttribute() {},
    removeAttribute() {},
    querySelectorAll: () => [],
    append() {},
    remove() {},
  });
  const page = Object.assign(new EventTarget(), {
    createElement,
    body: createElement(),
    defaultView: { requestAnimationFrame() {} },
  });
  return {
    ownerDocument: page,
    offsetHeight: 80,
    closest: (selector: string) => (selector === "[data-kanban-list]" ? null : { offsetHeight: 80, dataset: {} }),
    cloneNode: createElement,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 200, bottom: 80, width: 200, height: 80 }),
  };
};

const withHoveredElements = async (run: () => Promise<void>) => {
  const globals = globalThis as { Element?: unknown };
  const previous = globals.Element;
  globals.Element = HoveredElement;
  try {
    await run();
  } finally {
    globals.Element = previous;
  }
};

const dragEvent = (target: unknown, itemId: string) => {
  const event = {
    target,
    defaultPrevented: false,
    dataTransfer: { dropEffect: "", effectAllowed: "", setData() {}, getData: () => itemId },
    clientX: 0,
    clientY: 0,
    preventDefault: () => {
      event.defaultPrevented = true;
    },
    stopPropagation() {},
  };
  return event;
};

const boardColumns: KanbanRendererBoardColumn[] = [
  { id: "todo", titles: ["Alpha", "Beta"] },
  { id: "done", titles: ["Gamma"] },
].map(({ id, titles }) => ({
  id,
  label: id,
  canCreate: false,
  actions: [],
  items: titles.map((title) => ({ id: title.toLowerCase(), cardProps: { title } })),
}));

const dragOnBoard = async (manualOrder: boolean, destination: string, beforeItemId?: string) => {
  const moves: unknown[] = [];
  const view = await renderWithFocus(
    <ChakraProvider value={psTheme}>
      <KanbanRendererBoard
        manualOrder={manualOrder}
        columns={boardColumns}
        onMoveItem={(...move) => {
          moves.push(move);
        }}
      />
    </ChakraProvider>,
  );
  const divs = () => view.byTag("div");
  const column = (id: string) => divs().find((element) => element.props["data-testid"] === `board-column-${id}`)!;
  try {
    const card = divs().find((element) => element.props["data-testid"] === "renderer-card")!;
    const hovered = new HoveredElement({ itemId: beforeItemId });
    await act(async () => card.props.onDragStart({ ...dragEvent(undefined, "alpha"), currentTarget: dragSource() }));
    const over = dragEvent(hovered, "alpha");
    await act(async () => column(destination).props.onDragOver(over));
    const feedback = column(destination).props["data-drop-target"];
    await act(async () => column(destination).props.onDrop(dragEvent(hovered, "alpha")));
    return { feedback, dropEffect: over.dataTransfer.dropEffect, moves };
  } finally {
    await view.unmount();
  }
};

describe("board drops", () => {
  test("a sorted column shows no target for a drag within itself and moves nothing", async () => {
    await withHoveredElements(async () => {
      expect(await dragOnBoard(false, "todo", "beta")).toEqual({ feedback: undefined, dropEffect: "none", moves: [] });
    });
  });

  test("a sorted board still moves a card to another column, without an insertion point", async () => {
    await withHoveredElements(async () => {
      expect(await dragOnBoard(false, "done", "gamma")).toEqual({
        feedback: "column",
        dropEffect: "move",
        moves: [["alpha", "done", { beforeItemId: undefined, targetGroupKey: undefined, targetLane: undefined }]],
      });
    });
  });

  test("a manually ordered column accepts reordering within itself", async () => {
    await withHoveredElements(async () => {
      expect(await dragOnBoard(true, "todo", "beta")).toEqual({
        feedback: "column",
        dropEffect: "move",
        moves: [["alpha", "todo", { beforeItemId: "beta", targetGroupKey: undefined, targetLane: undefined }]],
      });
    });
  });

  test("a sorted board accepts another group or lane in the same column", () => {
    const todo = JSON.stringify(["[null]", "todo"]);
    const dragged = { id: "alpha", cell: todo, groupKey: "high" };
    const target = (cell: string, targetGroupKey?: string) => ({ cell, targetGroupKey, beforeItemId: "beta" });
    expect(acceptedDropTarget(target(todo, "high"), dragged, false)).toBeUndefined();
    expect(acceptedDropTarget(target(todo, "low"), dragged, false)).toEqual({
      cell: todo,
      targetGroupKey: "low",
      beforeItemId: undefined,
    });
    const otherLane = JSON.stringify(['["v1"]', "todo"]);
    expect(acceptedDropTarget(target(otherLane), dragged, false)?.cell).toBe(otherLane);
  });
});

const statusAttributes: AttributeDescriptor[] = [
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
const listSettings = (columnGrouping: string): KanbanRendererSettings => ({
  viewMode: "list",
  columnGrouping,
  rowGrouping: NO_GROUPING,
  displayProperties: [],
});
const listItems = (
  rows: KanbanRendererRow[],
  columnGrouping: string,
  sorts: ViewSort[],
  onMove: (move: KanbanRendererMove) => void = () => {},
): KanbanRendererListItem[] =>
  buildKanbanRendererListItems({
    settings: listSettings(columnGrouping),
    sorts,
    search: "",
    visibleRows: rows,
    grouped: groupRows(rows, { attributes: statusAttributes, columnGrouping, rowGrouping: NO_GROUPING }),
    attributes: statusAttributes,
    onMove,
  });
const row = (id: string, status: string): KanbanRendererRow => ({ id, title: id, attributes: { status } });

describe("list row affordance", () => {
  test("a sorted list without another group to move to has no draggable rows", () => {
    const ungrouped = listItems([row("a", "todo"), row("b", "done")], NO_GROUPING, byTitle);
    expect(ungrouped.map((item) => [item.draggable, Boolean(item.onDropRow)])).toEqual([
      [false, false],
      [false, false],
    ]);
    const [onlyGroup] = listItems([row("a", "todo"), row("b", "todo")], "status", byTitle);
    expect(onlyGroup?.children?.map((item) => item.draggable)).toEqual([false, false]);
  });

  test("a grouped sorted list keeps rows draggable to another group without reordering", () => {
    const moves: KanbanRendererMove[] = [];
    const [todoGroup, doneGroup] = listItems([row("a", "todo"), row("b", "done")], "status", byTitle, (move) =>
      moves.push(move),
    );
    const first = todoGroup?.children?.[0];
    expect([first?.draggable, first?.onDropRow]).toEqual([true, undefined]);
    doneGroup?.onDropRow?.("a");
    expect(moves).toEqual([{ rowId: "a", attributes: { status: "done" } }]);
  });

  test("an unsorted list keeps rows draggable and reorderable", () => {
    const [first] = listItems([row("a", "todo")], NO_GROUPING, []);
    expect([first?.draggable, typeof first?.onDropRow]).toEqual([true, "function"]);
  });

  test("a sorted list shows no target on the dragged row's own group and accepts another group", async () => {
    const drops: string[] = [];
    const group = (id: string, children: string[]): KanbanRendererListItem => ({
      id: `group::${id}`,
      title: id,
      isGroup: true,
      onDropRow: (rowId) => drops.push(`${rowId}->${id}`),
      children: children.map((title) => ({ id: title, title, draggable: true })),
    });
    const view = await renderWithFocus(
      <ChakraProvider value={psTheme}>
        <KanbanRendererList manualOrder={false} items={[group("todo", ["a", "b"]), group("done", ["c"])]} />
      </ChakraProvider>,
    );
    const listRow = (index: number): ReactTestInstance =>
      view.byTag("div").filter((element) => element.props["data-kanban-list-row"] !== undefined)[index]!;
    try {
      await act(async () =>
        listRow(1).props.onDragStart({ ...dragEvent(undefined, "a"), currentTarget: dragSource() }),
      );
      const own = dragEvent(undefined, "a");
      await act(async () => listRow(0).props.onDragOver(own));
      expect([own.defaultPrevented, listRow(0).props["data-drop-target"]]).toEqual([false, undefined]);
      await act(async () => listRow(0).props.onDrop(dragEvent(undefined, "a")));
      const other = dragEvent(undefined, "a");
      await act(async () => listRow(3).props.onDragOver(other));
      expect([other.defaultPrevented, listRow(3).props["data-drop-target"]]).toEqual([true, "true"]);
      await act(async () => listRow(3).props.onDrop(dragEvent(undefined, "a")));
      expect(drops).toEqual(["a->done"]);
    } finally {
      await view.unmount();
    }
  });
});
