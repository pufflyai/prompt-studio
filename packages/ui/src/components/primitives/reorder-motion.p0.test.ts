import { expect, test } from "bun:test";
import { reorderMotion, reorderPreview, reorderShift } from "./reorder-motion";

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

test("RTL horizontal neighbors move right to fill a slot without reversing pointer movement", () => {
  const item = { isDragging: false, transform: { x: -8, y: 0 }, activeNodeRect: { width: 100, height: 20 } };
  expect(reorderMotion(item, -1, true)._rtl?.transform).toBe("translateX(100px)");
  expect(reorderMotion({ ...item, isDragging: true }, -1, true).transform).toBe("translateX(-8px)");
});
