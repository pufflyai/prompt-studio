import { expect, test } from "bun:test";
import { ChakraProvider, LocaleProvider } from "@chakra-ui/react";
import { renderWithFocus } from "@/test-utils/keyboard";
import { psTheme } from "@/theme";
import type { KanbanRendererBoardColumn } from "./kanban-renderer-board";
import { BoardColumnCards } from "./kanban-renderer-board-column";

const column: KanbanRendererBoardColumn = {
  id: "todo",
  label: "To do",
  canCreate: false,
  actions: [],
  items: ["Write spec", "Review draft", "Ship it"].map((title, index) => ({
    id: `card-${index}`,
    cardProps: { title },
  })),
};

const Column = (props: { locale?: string; selectedItemId?: string | null; leaves: string[] }) => {
  const { locale = "en", selectedItemId = null, leaves } = props;
  return (
    <ChakraProvider value={psTheme}>
      <LocaleProvider locale={locale}>
        <BoardColumnCards
          loadedPage={0}
          column={column}
          selectedItemId={selectedItemId}
          draggedKey={null}
          revealedItemId={null}
          onDragStart={() => () => undefined}
          onDragEnd={() => undefined}
          onDragTarget={() => undefined}
          onDrop={() => undefined}
          onLeaveColumn={(direction) => leaves.push(direction)}
        />
      </LocaleProvider>
    </ChakraProvider>
  );
};

test("a kanban column is one Tab stop that starts on the selected card", async () => {
  const first = await renderWithFocus(<Column leaves={[]} />);
  try {
    expect(first.tabStops("button")).toEqual(["Write spec"]);
  } finally {
    await first.unmount();
  }
  const selected = await renderWithFocus(<Column selectedItemId="card-1" leaves={[]} />);
  try {
    expect(selected.tabStops("button")).toEqual(["Review draft"]);
    await selected.focus("Ship it");
    expect(selected.tabStops("button")).toEqual(["Ship it"]);
  } finally {
    await selected.unmount();
  }
});

test("Left and Right leave a kanban column in reading order, and PageDown is handled", async () => {
  const leaves: string[] = [];
  const ltr = await renderWithFocus(<Column leaves={leaves} />);
  try {
    await ltr.press("Write spec", "ArrowRight");
    expect(await ltr.press("Write spec", "PageDown")).toBe(true);
    expect(await ltr.press("Write spec", "ArrowLeft", { altKey: true })).toBe(false);
  } finally {
    await ltr.unmount();
  }
  const rtl = await renderWithFocus(<Column locale="ar" leaves={leaves} />);
  try {
    await rtl.press("Write spec", "ArrowRight");
  } finally {
    await rtl.unmount();
  }
  expect(leaves).toEqual(["next", "previous"]);
});
