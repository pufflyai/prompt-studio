import { expect, test } from "bun:test";
import { reorderPreview, reorderShift } from "./reorder-motion";

test("a row opens exactly one slot at either edge without displacing itself", () => {
  const items = ["a", "b", "c", "d"].map((id) => ({ id }));
  const shifts = (active: string, edge: "before" | "after") => {
    const shift = reorderPreview(items, active, { id: "c", edge });
    return items.map((_, index) => shift(index));
  };
  expect(shifts("a", "before")).toEqual([0, -1, 0, 0]);
  expect(shifts("a", "after")).toEqual([0, -1, -1, 0]);
  expect(shifts("d", "before")).toEqual([0, 0, 1, 0]);
  expect(shifts("d", "after")).toEqual([0, 0, 0, 0]);
});

test("moving between lists closes the old gap and opens the destination", () => {
  expect([0, 1, 2].map((index) => reorderShift(index, 1, Infinity))).toEqual([0, 0, -1]);
  expect([0, 1, 2].map((index) => reorderShift(index, Infinity, 1))).toEqual([0, 1, 1]);
});
