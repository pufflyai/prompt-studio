import { expect, test } from "bun:test";
import { defaultCategories } from "../memory-categories";
import { changeGrouping, defaultDisplay, memorySections, readDisplay } from "./memory-display";

const entries = [
  { id: "old", category: "workflow", createdAt: "2026-03-27T09:00:00Z", editedAt: "2026-04-01T10:00:00Z" },
  { id: "unknown" },
  { id: "first", category: "project", createdAt: "2026-03-28T23:30:00Z" },
  { id: "last", category: "project", createdAt: "2026-03-29T20:30:00Z" },
  { id: "other", category: "workflow", createdAt: "2026-03-29T10:00:00Z" },
];
const days = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Berlin", dateStyle: "medium" });
const sections = (display = defaultDisplay) => memorySections(defaultCategories, entries, display, days);

test("category order, local date subgroups across DST and undated legacy entries", () => {
  const result = sections();
  expect(result.map((group) => group.key)).toEqual(["general", "project", "workflow"]);
  expect(result[0]?.children[0]?.key).toBe("");
  expect(result[1]?.children.map((group) => [group.key, group.entries.map((row) => row.id)])).toEqual([
    ["Mar 29, 2026", ["last", "first"]],
  ]);
  expect(result[2]?.children.map((group) => group.key)).toEqual(["Mar 29, 2026", "Mar 27, 2026"]);
});

test("swapping the group and subgroup orders dates first and preserves category order within them", () => {
  const display = changeGrouping(defaultDisplay, "added");
  expect(display.subgroup).toBe("category");
  const groups = sections({ ...display, order: "oldest" });
  expect(groups.map((group) => group.key)).toEqual(["Mar 27, 2026", "Mar 29, 2026", ""]);
  expect(groups[1]?.children.map((group) => group.key)).toEqual(["project", "workflow"]);
  expect(sections({ ...display, subgroup: "none" })[0]?.children).toEqual([]);
});

test("a flat display never mutates the saved order and sorts missing dates last", () => {
  const flat = changeGrouping(defaultDisplay, "none");
  expect(flat.subgroup).toBe("none");
  expect(sections(flat)[0]?.entries.map((entry) => entry.id)).toEqual(["last", "other", "first", "old", "unknown"]);
  expect(entries.map((entry) => entry.id)).toEqual(["old", "unknown", "first", "last", "other"]);
  expect(readDisplay(flat)).toEqual(flat);
  expect(readDisplay({ ...flat, subgroup: "added" })).toEqual(defaultDisplay);
  expect(readDisplay({ ...defaultDisplay, subgroup: "category" })).toEqual(defaultDisplay);
  expect(readDisplay(null)).toEqual(defaultDisplay);
});
