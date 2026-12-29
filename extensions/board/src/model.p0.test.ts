import { expect, test } from "bun:test";
import { changeSchema, draw, initial, position, readShapes } from "./model";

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
