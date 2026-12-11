import { describe, expect, test } from "bun:test";
import { LocaleProvider } from "@chakra-ui/react";
import { renderWithFocus } from "@/test-utils/keyboard";
import {
  appendTypeahead,
  findRecoveryTarget,
  findTypeaheadMatch,
  getRovingTarget,
  useRovingFocus,
} from "./roving-focus";

describe("getRovingTarget", () => {
  const move = (key: string, index: number, extra: Partial<Parameters<typeof getRovingTarget>[0]> = {}) =>
    getRovingTarget({ key, index, count: 5, ...extra });

  test("arrows follow the orientation, and Left and Right swap in a right-to-left layout", () => {
    expect(move("ArrowRight", 1)).toBe(2);
    expect(move("ArrowDown", 1)).toBeUndefined();
    expect(move("ArrowDown", 1, { orientation: "vertical" })).toBe(2);
    expect(move("ArrowRight", 1, { orientation: "vertical" })).toBeUndefined();
    expect(move("ArrowRight", 1, { dir: "rtl" })).toBe(0);
    expect(move("ArrowLeft", 1, { dir: "rtl" })).toBe(2);
  });

  test("ends stop or wrap, and disabled items are skipped", () => {
    expect(move("ArrowRight", 4)).toBeUndefined();
    expect(move("ArrowRight", 4, { loop: true })).toBe(0);
    expect(move("ArrowRight", 1, { isDisabled: (index) => index === 2 })).toBe(3);
    expect(move("Home", 3, { isDisabled: (index) => index === 0 })).toBe(1);
    expect(move("End", 0, { isDisabled: (index) => index === 4 })).toBe(3);
  });

  test("PageUp and PageDown move a page and stop at the ends", () => {
    expect(getRovingTarget({ key: "PageDown", index: 0, count: 30, pageSize: 10 })).toBe(10);
    expect(getRovingTarget({ key: "PageDown", index: 25, count: 30, pageSize: 10 })).toBe(29);
    expect(getRovingTarget({ key: "PageUp", index: 5, count: 30, pageSize: 10 })).toBe(0);
    expect(getRovingTarget({ key: "PageDown", index: 0, count: 30 })).toBeUndefined();
  });

  test("a grid moves by rows vertically and stops at its edges", () => {
    expect(move("ArrowDown", 1, { columns: 2 })).toBe(3);
    expect(move("ArrowUp", 1, { columns: 2 })).toBeUndefined();
    expect(move("ArrowRight", 4, { columns: 2, loop: true })).toBeUndefined();
  });
});

describe("type-ahead", () => {
  const labels = ["Apple", "Banana", "Blueberry", "Éclair", undefined, "Cherry"];

  test("matches a label prefix, ignoring case and accents", () => {
    expect(findTypeaheadMatch(labels, "bl", 0)).toBe(2);
    expect(findTypeaheadMatch(labels, "ecl", 0)).toBe(3);
    expect(findTypeaheadMatch(labels, "z", 0)).toBeUndefined();
  });

  test("repeating a character steps through the matches and wraps", () => {
    expect(findTypeaheadMatch(labels, "b", 1)).toBe(2);
    expect(findTypeaheadMatch(labels, "bb", 2)).toBe(1);
  });

  test("a pause starts a new query", () => {
    const typed = appendTypeahead({ query: "b", at: 1000 }, "l", 1200);
    expect(typed.query).toBe("bl");
    expect(appendTypeahead(typed, "c", 2000).query).toBe("c");
  });
});

test("recovering focus prefers the next remaining item, then the previous one", () => {
  expect(findRecoveryTarget(["a", "b", "c"], ["a", "c"], "b")).toBe("c");
  expect(findRecoveryTarget(["a", "b", "c"], ["a", "b"], "c")).toBe("b");
  expect(findRecoveryTarget(["a", "b", "c"], ["a"], "b", (id) => id === "a")).toBeUndefined();
  expect(findRecoveryTarget(["a", "c"], ["a", "c"], "b")).toBeUndefined();
});

interface ListProps {
  items: string[];
  disabled?: string[];
  selectedId?: string;
  onMove?: (id: string) => void;
}

const List = ({ items, disabled = [], selectedId, onMove }: ListProps) => {
  const roving = useRovingFocus<HTMLButtonElement>({
    ids: items,
    selectedId,
    orientation: "vertical",
    pageSize: 2,
    isDisabled: (id) => disabled.includes(id),
    getLabel: (id) => id,
    onMove,
  });
  return (
    <div role="listbox">
      {items.map((id) => (
        <button key={id} type="button" role="option" aria-label={id} {...roving.getItemProps(id)}>
          {id}
        </button>
      ))}
    </div>
  );
};

test("a roving group moves real focus with arrows, pages and type-ahead, skipping disabled items", async () => {
  const moves: string[] = [];
  const items = ["Alpha", "Bravo", "Charlie", "Delta", "Echo"];
  const view = await renderWithFocus(<List items={items} disabled={["Bravo"]} onMove={(id) => moves.push(id)} />);
  try {
    expect(view.tabStops("option")).toEqual(["Alpha"]);
    await view.press("Alpha", "ArrowDown");
    expect(view.focusedLabel()).toBe("Charlie");
    expect(view.tabStops("option")).toEqual(["Charlie"]);
    await view.press("Charlie", "PageDown");
    expect(view.focusedLabel()).toBe("Echo");
    await view.press("Echo", "d");
    expect(view.focusedLabel()).toBe("Delta");
    await view.press("Delta", "b");
    expect(view.focusedLabel()).toBe("Delta");
    // Alt with an arrow belongs to reordering and browser shortcuts.
    expect(await view.press("Delta", "ArrowUp", { altKey: true })).toBe(false);
    expect(moves).toEqual(["Charlie", "Echo", "Delta"]);
  } finally {
    await view.unmount();
  }
});

test("a space that continues a type-ahead query never presses the focused item", async () => {
  const view = await renderWithFocus(<List items={["Archive", "My Documents", "My Music"]} />);
  try {
    await view.press("Archive", "m");
    expect(view.focusedLabel()).toBe("My Documents");
    await view.press("My Documents", "y");
    // "my " still matches the focused item, so focus stays, but the space must not reach the button.
    expect(await view.press("My Documents", " ")).toBe(true);
    await view.press("My Documents", "m");
    expect(view.focusedLabel()).toBe("My Music");
  } finally {
    await view.unmount();
  }
});

test("after focus leaves the group, its Tab stop follows the selection again", async () => {
  const Page = ({ selectedId }: { selectedId: string }) => (
    <>
      <List items={["Alpha", "Bravo", "Charlie"]} selectedId={selectedId} />
      <button type="button" aria-label="Editor" tabIndex={0} />
    </>
  );
  const view = await renderWithFocus(<Page selectedId="Alpha" />);
  try {
    await view.press("Alpha", "ArrowDown");
    expect(view.tabStops("option")).toEqual(["Bravo"]);
    await view.focus("Editor");
    await view.update(<Page selectedId="Charlie" />);
    expect(view.tabStops("option")).toEqual(["Charlie"]);
  } finally {
    await view.unmount();
  }
});

test("removing the focused item moves focus to its neighbour instead of the page", async () => {
  const view = await renderWithFocus(<List items={["Alpha", "Bravo", "Charlie"]} />);
  try {
    await view.press("Alpha", "ArrowDown");
    expect(view.focusedLabel()).toBe("Bravo");
    await view.update(<List items={["Alpha", "Charlie"]} />);
    expect(view.focusedLabel()).toBe("Charlie");
    expect(view.tabStops("option")).toEqual(["Charlie"]);
    await view.update(<List items={["Alpha"]} />);
    expect(view.focusedLabel()).toBe("Alpha");
  } finally {
    await view.unmount();
  }
});

test("a roving group in a right-to-left layout moves Left to the next item", async () => {
  const Row = () => {
    const roving = useRovingFocus<HTMLButtonElement>({ ids: ["one", "two"] });
    return (
      <div role="toolbar">
        {["one", "two"].map((id) => (
          <button key={id} type="button" aria-label={id} {...roving.getItemProps(id)} />
        ))}
      </div>
    );
  };
  const view = await renderWithFocus(
    <LocaleProvider locale="ar">
      <Row />
    </LocaleProvider>,
  );
  try {
    await view.press("one", "ArrowLeft");
    expect(view.focusedLabel()).toBe("two");
  } finally {
    await view.unmount();
  }
});
