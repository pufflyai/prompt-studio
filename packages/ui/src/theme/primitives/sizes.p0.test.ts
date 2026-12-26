import { expect, test } from "bun:test";
import { radii } from "./sizes";

test("no radius is a percentage, which would turn a wide pill into an ellipse", () => {
  const percentages = Object.entries(radii).filter(([, { value }]) => value.endsWith("%"));
  expect(percentages).toEqual([]);
});
