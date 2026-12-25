import { expect, test } from "bun:test";
import { calculateStatusBarLayout, projectStatusBarDrop, statusBarPreview } from "./status-bar-layout";

const widgets = [
  { id: "drag", slot: "leading" },
  { id: "first", slot: "center" },
  { id: "second", slot: "center" },
  { id: "right", slot: "trailing" },
] as const;
const geometry = { width: 500, gap: 1, widths: { drag: 70, first: 50, second: 80, right: 40 } };

test("a center placeholder is between its neighbors and the whole group is centered", () => {
  const items = projectStatusBarDrop(widgets, "drag", { slot: "center", id: "first", edge: "after" })!;
  const layout = calculateStatusBarLayout(items, geometry);
  expect(layout.offsets).toEqual({ first: 149, drag: 200, second: 271, right: 460 });
});

test("an empty alignment uses its final position and a full bar leaves room for the placeholder", () => {
  const items = projectStatusBarDrop(widgets, "right", { slot: "trailing" })!;
  const narrow = calculateStatusBarLayout(items, { ...geometry, width: 100 });
  expect(narrow).toMatchObject({ width: 243, offsets: { drag: 0, first: 71, second: 122, right: 203 } });
  const emptyCenter = projectStatusBarDrop([{ id: "drag", slot: "leading" }], "drag", { slot: "center" })!;
  expect(calculateStatusBarLayout(emptyCenter, geometry).offsets.drag).toBe(215);
  expect(projectStatusBarDrop(widgets, "drag", { slot: "center", id: "missing", edge: "before" })).toBeUndefined();
});

test("the original drop position keeps the same widget order", () => {
  expect(projectStatusBarDrop(widgets, "first", { slot: "center", id: "first" })).toEqual(widgets);
});

test("drop areas include their widgets when a crowded group crosses a third", () => {
  const narrow = calculateStatusBarLayout(widgets, { ...geometry, width: 100 });
  expect(narrow.boundaries).toEqual([0, 71, 202, 243]);
  expect(calculateStatusBarLayout([], { ...geometry, width: 300 }).boundaries).toEqual([0, 100, 200, 300]);
});

test("a narrow empty center never covers the last leading or first trailing widget", () => {
  for (const slot of ["leading", "trailing"] as const) {
    const items = [
      { id: "wide", slot },
      { id: "small", slot },
      { id: "opposite", slot: slot === "leading" ? "trailing" : "leading" },
    ] as const;
    const sizes = { width: 300, gap: 4, widths: { wide: 250, small: 20, opposite: 20 } };
    const { boundaries, offsets } = calculateStatusBarLayout(items, sizes, true);
    expect(boundaries[2] - boundaries[1]).toBeGreaterThan(0);
    for (const item of items) {
      if (item.slot === "leading") expect(offsets[item.id]! + sizes.widths[item.id]).toBeLessThanOrEqual(boundaries[1]);
      else expect(offsets[item.id]!).toBeGreaterThanOrEqual(boundaries[2]);
    }
  }
});

test("crowded status bars preview the resting position without space reserved for empty targets", () => {
  const items = [{ id: "wide", slot: "leading" }] as const;
  const sizes = { width: 300, gap: 4, widths: { wide: 280 } };
  expect(calculateStatusBarLayout(items, sizes, true).width).toBe(336);
  expect(statusBarPreview(items, sizes, "wide", { slot: "center" })?.offsets.wide).toBe(10);
  expect(statusBarPreview(items, sizes, "wide", { slot: "trailing" })?.offsets.wide).toBe(20);
  expect(statusBarPreview(items, sizes, "wide", { slot: "leading" })).toBeUndefined();
  // Scrolling into a temporary drop area must not move the preview away from the release point.
  expect(statusBarPreview(items, sizes, "wide", { slot: "center" }, 36)?.offsets.wide).toBe(46);
});
