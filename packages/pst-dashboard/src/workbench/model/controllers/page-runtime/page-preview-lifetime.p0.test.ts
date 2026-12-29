import { expect, test } from "bun:test";
import { modePanelFixture } from "./mode-panel-state.fixture";

test("page navigation closes every unpinned Main tab", () => {
  const s = modePanelFixture();
  s.open("kept", "main", "pin");
  s.open("temporary", "main");
  s.navigate("alpha-list");
  expect(s.ids("main")).toEqual([]);
  s.navigate("alpha");
  expect(s.ids("main")).toEqual(["kept"]);
});

test.each(["side", "secondary"] as const)("page navigation keeps a tab that a person opened in %s", (region) => {
  const s = modePanelFixture();
  s.open("kept", region, "pin");
  s.open("temporary", region);
  s.w.shell.setRegionOpen(region, true);
  s.navigate("alpha-list");
  expect(s.ids(region)).toEqual(["temporary", "kept"]);
  expect(s.w.shell.getRegionState(region).open).toBe(true);
  s.open("next", region);
  expect(s.ids(region)).toEqual(["next", "kept"]);
});

test("each mode keeps its own previews across mode and page changes", () => {
  const s = modePanelFixture();
  s.open("alpha-preview", "side");
  s.navigate("beta");
  s.open("beta-preview", "secondary");
  s.navigate("alpha");
  expect(s.ids("side")).toEqual(["alpha-preview"]);
  s.navigate("alpha-list");
  expect(s.ids("side")).toEqual(["alpha-preview"]);
  s.navigate("beta");
  expect(s.ids("secondary")).toEqual(["beta-preview"]);
});

test("changing the page's resource keeps the preview beside it", () => {
  const s = modePanelFixture();
  s.navigate("document", "old");
  s.open("temporary", "side");
  s.navigate("document", "next");
  expect(s.ids("main")).toEqual(["next"]);
  expect(s.ids("side")).toEqual(["temporary"]);
  s.navigate("document", "old");
  expect(s.ids("main")).toEqual(["old"]);
  expect(s.ids("side")).toEqual(["temporary"]);
});

test("refreshing metadata and reselecting the current page preserve its previews", () => {
  const s = modePanelFixture();
  s.navigate("document", "source");
  s.open("temporary", "side");
  s.w.pages.refreshResource({ type: "document", id: "source", label: "Updated" });
  s.navigate("document", "source");
  expect(s.ids("side")).toEqual(["temporary"]);
});
