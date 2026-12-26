import { expect, test } from "bun:test";
import type { CollisionDetection, Modifier } from "@dnd-kit/core";
import { laneFreedom, lockToAxis, nearestInLane, slideWithin } from "./drag-motion";

const lane = { left: 100, top: 40, right: 300, bottom: 68 };
const rect = { ...lane, width: 200, height: 28 };
const drag = (modifier: Modifier, x: number, y: number) => {
  const input = { transform: { x, y, scaleX: 1, scaleY: 1 }, activeNodeRect: rect };
  const { x: left, y: top } = modifier(input as unknown as Parameters<Modifier>[0]);
  return { x: left, y: top };
};

test("a dragged item ignores sideways movement", () => {
  expect(drag(lockToAxis("y"), 90, 12)).toEqual({ x: 0, y: 12 });
  expect(drag(lockToAxis("x"), 90, 12)).toEqual({ x: 90, y: 0 });
});

test("an item that can leave its list eases off the axis outside it", () => {
  expect(laneFreedom({ x: 100, y: 500 }, lane, "y")).toBe(0);
  expect(laneFreedom({ x: 324, y: 500 }, lane, "y")).toBe(0.5);
  expect(laneFreedom({ x: 900, y: 500 }, lane, "y")).toBe(1);
  expect(laneFreedom({ x: 900, y: 50 }, lane, "x")).toBe(0);
});

test("an item in a strip stops at both ends", () => {
  const strip = { current: { getBoundingClientRect: () => ({ left: 0, right: 400 }) } as Element };
  expect(drag(slideWithin(strip), -500, 9)).toEqual({ x: -100, y: 0 });
  expect(drag(slideWithin(strip), 500, 9)).toEqual({ x: 100, y: 0 });
  const column = { current: { getBoundingClientRect: () => ({ top: 0, bottom: 200 }) } as Element };
  expect(drag(slideWithin(column, "y"), 9, -500)).toEqual({ x: 0, y: -40 });
  expect(drag(slideWithin(column, "y"), 9, 500)).toEqual({ x: 0, y: 132 });
});

test("sideways drift keeps an item's place in the list", () => {
  const rows = { first: 0, second: 30, third: 60 };
  const input = {
    droppableContainers: Object.keys(rows).map((id) => ({ id })),
    droppableRects: new Map(
      Object.entries(rows).map(([id, top]) => [id, { left: 0, right: 200, top, bottom: top + 28 }]),
    ),
  };
  const at = (x: number, y: number) =>
    nearestInLane("y")({ ...input, pointerCoordinates: { x, y } } as unknown as Parameters<CollisionDetection>[0]).map(
      ({ id }) => id,
    );
  expect(at(900, 40)).toEqual(["second"]);
  expect(at(10, 500)).toEqual(["third"]);
});
