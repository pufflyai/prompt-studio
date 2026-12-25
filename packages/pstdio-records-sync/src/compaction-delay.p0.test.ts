import { expect, test } from "bun:test";
import { compactionDelay } from "./compaction-delay";

test("writers get the first opportunity to compact and readers retain a staggered fallback", () => {
  expect(compactionDelay(true, 0)).toBe(0);
  expect(compactionDelay(true, 0.5)).toBe(2_500);
  expect(compactionDelay(true, 1)).toBe(compactionDelay(false, 0));
  expect(compactionDelay(false, 0.5)).toBe(17_500);
  expect(compactionDelay(false, 1)).toBe(30_000);
});
