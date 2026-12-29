import { expect, test } from "bun:test";
import { definePage, workbenchModes, workbenchPages } from "./index";

const base = {
  id: "board",
  title: "Reading board",
  path: "board",
  mode: workbenchModes.project,
  view: { kind: "view" as const, id: "board" },
};

test("a page opens its view in the format that hosts read", () => {
  expect<unknown>(definePage(base)).toEqual({
    id: "board",
    ref: { kind: "page", id: "board" },
    title: "Reading board",
    path: "board",
    mode: workbenchModes.project,
    main: { kind: "view", view: base.view, cardinality: "one", presentation: "page" },
    slots: [],
    panels: {},
  });
  const tab = { query: () => ({ label: "Pancakes" }) };
  const page = definePage({ ...base, parent: workbenchPages.start, tab, reuseViewForResources: true });
  expect(page.main).toEqual({
    kind: "view",
    view: base.view,
    cardinality: "one",
    presentation: "page",
    tab,
    reuseViewForResources: true,
  });
  expect(page).not.toHaveProperty("tab");
  expect(page).not.toHaveProperty("view");
});

test.each([
  ["main", { main: { kind: "panels" } }, "Set its view"],
  ["slots", { slots: [] }, "<Panel"],
  ["regionSettings", { regionSettings: {} }, "The mode"],
])("a page that sets %s fails when it loads", (name, extra, replacement) => {
  const load = () => definePage({ ...base, ...extra } as never);
  expect(load).toThrow(`Page "board" cannot set "${name}"`);
  expect(load).toThrow(replacement);
});

test("the URL keeps the selected tab, so no param can use its name", () => {
  expect(() => definePage({ ...base, params: { tab: { type: "string" } } })).toThrow('a param named "tab"');
});
