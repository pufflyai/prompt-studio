import { expect, test } from "bun:test";
import type { ModelQuerySpec } from "./query";
import { mergeModelRanges } from "./relation-ranges";

const query = (ranges: number[][], limit: number, offset = 0) => {
  const reads: number[] = [];
  const specs: ModelQuerySpec[] = ranges.map((_, id) => ({
    sql: String(id),
    bindings: [],
    partition: {
      id,
      keys: [{ sql: "item", direction: "asc" }],
      resume: ([after]) => [{ sql: String(id), bindings: [after] }],
    },
  }));
  const rows = mergeModelRanges(specs, limit, offset, ([spec], size) => {
    reads.push(size);
    return ranges[Number(spec.sql)]
      .filter((key) => key > Number(spec.bindings[0] ?? -1))
      .slice(0, size)
      .map((key) => ({ k0: key, item: String(key) }));
  });
  return { reads, keys: rows.map((row) => row.k0) };
};

test("a single populated status in a union reads the page tail in one bounded seek", () => {
  const inbox = Array.from({ length: 101 }, (_, index) => index);
  const { keys, reads } = query([[], inbox, [], []], 100);
  expect(keys).toEqual(inbox.slice(0, 100));
  expect(reads).toEqual([1, 1, 1, 1, 99]);
});

test("the last range keeps the deduplicated order and skips only the requested offset", () => {
  const ranges = [
    [0, 1, 3],
    [1, 2, 3, 4, 5, 6, 7, 8],
  ];
  expect(query(ranges, 6, 1).keys).toEqual([1, 2, 3, 4, 5, 6]);
  expect(query(ranges, 2, 6).keys).toEqual([6, 7]);
  expect(query(ranges, 1, 9).keys).toEqual([]);
  expect(query(ranges, 0).reads).toEqual([]);
});
