import { expect, test } from "bun:test";
import { applyChange, changeSchema, draw, fields, initial, movement, position, readShapes } from "./model";

test("edits address one shape and deleting the first rectangle survives reopening", () => {
  const second = draw("Note", { x: 30, y: 20 });
  expect(readShapes(null)).toEqual([initial]);
  expect(readShapes({ [initial.id]: null, [second.id]: second })).toEqual([second]);
  expect(changeSchema.safeParse({ id: "../card", shape: null }).success).toBe(false);
  expect(changeSchema.safeParse({ id: initial.id, shape: second }).success).toBe(false);
});
test("dragging and resizing convert viewport deltas at the captured zoom", () => {
  const a = position(initial, 60, 30, 2, "move");
  expect([a.x, a.y]).toEqual([initial.x + 30, initial.y + 15]);
  const b = position(initial, 2000, 2000, 1, "nw");
  expect(b.width).toBe(48);
  expect(b.x + b.width).toBe(initial.x + initial.width);
  expect(b.y + b.height).toBe(initial.y + initial.height);
});

test("a stale drag only moves the shape, preserving synchronized text, color and size", () => {
  const edited: typeof initial = { ...initial, text: "Remote", color: "Mint", width: 310 };
  const items = new Map([[initial.id, edited]]);
  const move = movement(position(initial, 12, 5, 1, "move"), "move");
  applyChange(items, move);
  expect(items.get(initial.id)).toEqual({ ...edited, x: 104, y: 153 });
  expect(fields(move)).toEqual({ "/start/x": 104, "/start/y": 153 });
  expect(readShapes({ start: { x: 104, y: 153 } })).toEqual([{ ...initial, x: 104, y: 153 }]);
  items.clear();
  applyChange(items, move);
  expect(items.size).toBe(0);
});
