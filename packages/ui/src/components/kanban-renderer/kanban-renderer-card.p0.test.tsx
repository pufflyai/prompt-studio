import { describe, expect, test } from "bun:test";
import { ChakraProvider } from "@chakra-ui/react";
import { renderToStaticMarkup } from "react-dom/server";
import { psTheme } from "@/theme";
import type { KanbanRendererBoardColumn } from "./kanban-renderer-board";
import { BoardColumnCards } from "./kanban-renderer-board-column";

const column: KanbanRendererBoardColumn = {
  id: "done",
  label: "Done",
  canCreate: false,
  actions: [],
  items: [{ id: "gamma", cardProps: { title: "Gamma", onClick: () => {} } }],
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
