import { expect, test } from "bun:test";
import { paletteHighlightTarget } from "./palette-keys";

test("palette arrows wrap and pages move ten results without taking Home and End from the search text", () => {
  expect(paletteHighlightTarget("ArrowDown", 0, 3)).toBe(1);
  expect(paletteHighlightTarget("ArrowDown", 2, 3)).toBe(0);
  expect(paletteHighlightTarget("ArrowUp", 0, 3)).toBe(2);
  expect(paletteHighlightTarget("PageDown", 0, 25)).toBe(10);
  expect(paletteHighlightTarget("PageDown", 20, 25)).toBe(24);
  expect(paletteHighlightTarget("PageUp", 4, 25)).toBe(0);
  expect(paletteHighlightTarget("Home", 4, 25)).toBeUndefined();
  expect(paletteHighlightTarget("End", 4, 25)).toBeUndefined();
  expect(paletteHighlightTarget("ArrowDown", 0, 1)).toBe(0);
});
