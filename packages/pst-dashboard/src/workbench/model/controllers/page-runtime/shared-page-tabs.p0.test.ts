import { expect, test } from "bun:test";
import { modePanelFixture, pageRef } from "./mode-panel-state.fixture";

for (const scoped of [true, false]) {
  for (const region of ["side", "secondary"] as const) {
    test(`a restored page moved into ${region} stays across pages, modes and restart; scoped=${scoped}`, () => {
      const s = modePanelFixture(undefined, scoped);
      s.w.movePanel(s.w.pages.getContent()!.widgetId, region);
      const original = s.w.layout.getLayout().regions[region].widgets[0]!;
      s.navigate("alpha-list");
      expect(s.w.layout.listPanelInstances(region).map((tab) => tab.instanceId)).toEqual([original.widgetId]);
      expect(s.w.shell.getRegionState(region).open).toBe(true);
      s.w.pageLocations.navigate({ kind: "page", page: pageRef("alpha"), intent: "restore" });
      expect(s.w.layout.listPanelInstances(region).map((tab) => tab.instanceId)).toEqual([original.widgetId]);
      s.navigate("bare");
      expect(s.w.layout.listPanelInstances(region)).toEqual([]);
      s.navigate("alpha-list");
      expect(s.w.layout.listPanelInstances(region).map((tab) => tab.instanceId)).toEqual([original.widgetId]);
      const restored = modePanelFixture(s.saved, scoped, [], "alpha-list");
      expect(restored.w.layout.listPanelInstances(region).map((tab) => tab.instanceId)).toEqual([original.widgetId]);
    });

    test(`a resource moved into ${region} stays when another resource and page open; scoped=${scoped}`, () => {
      const s = modePanelFixture(undefined, scoped);
      s.navigate("document", "a");
      s.w.movePanel(s.w.pages.getContent()!.widgetId, region);
      const original = s.w.layout.getLayout().regions[region].widgets[0]!;
      s.navigate("document", "b");
      expect(s.ids(region)).toEqual(["a"]);
      s.navigate("alpha-list");
      expect(s.ids(region)).toEqual(["a"]);
      s.w.closePlacement(original.placementIdentity!);
      expect(s.ids(region)).toEqual([]);
      expect(s.w.pages.store.getState().activePageId).toBe("alpha-list");
      expect(s.w.shell.getRegionState(region).open).toBe(false);
      s.navigate("alpha");
      expect(s.ids(region)).toEqual([]);
    });
  }
}

test("a single-resource page moved to Side keeps its resource when another resource opens", () => {
  const s = modePanelFixture();
  s.w.pages.registerPage({
    id: "single",
    ref: pageRef("single"),
    path: "single",
    modeId: "alpha",
    parentId: "alpha",
    resource: { kinds: [{ kind: "resource-kind", id: "document" }] },
    view: { kind: "view", id: "document" },
  });
  s.navigate("single", "a");
  s.w.movePanel(s.w.pages.getContent()!.widgetId, "side");
  s.navigate("single", "b");
  expect(s.ids("side")).toEqual(["a"]);
  expect(s.w.getPrimaryResource()?.id).toBe("b");
});

test("a shared page resource survives another owner's refresh and can be unpinned and replaced", () => {
  const s = modePanelFixture();
  s.navigate("document", "a");
  s.w.movePanel(s.w.pages.getContent()!.widgetId, "side");
  const original = s.w.layout.getLayout().regions.side.widgets[0]!;
  s.navigate("alpha-list");
  s.open("other", "secondary", "pin");
  expect(s.ids("side")).toEqual(["a"]);
  s.w.pinPlacement(original.placementIdentity!, false);
  expect(s.w.layout.listPanelInstances("side")[0]?.tabRetention).toBe("preview");
  s.open("replacement", "side");
  expect(s.ids("side")).toEqual(["replacement"]);
  s.navigate("alpha");
  expect(s.ids("side")).toEqual(["replacement"]);
});

test.each([true, false])("removing a page owner removes its suspended shared tabs; scoped=%s", (scoped) => {
  const s = modePanelFixture(undefined, scoped);
  const registration = s.w.pages.registerPage({
    id: "owned",
    ref: pageRef("owned"),
    path: "owned",
    modeId: "alpha",
    parentId: "alpha",
    resource: { kinds: [{ kind: "resource-kind", id: "document" }] },
    view: { kind: "view", id: "document" },
  });
  s.navigate("owned", "a");
  s.w.movePanel(s.w.pages.getContent()!.widgetId, "side");
  s.navigate("bare");
  registration.dispose();
  s.navigate("alpha-list");
  expect(s.ids("side")).toEqual([]);
  expect(s.w.shell.getRegionState("side").open).toBe(false);
});

test("a moved page tab returns to Main for explicit section navigation", () => {
  const s = modePanelFixture();
  s.navigate("document", "a");
  s.w.movePanel(s.w.pages.getContent()!.widgetId, "side");
  const section = { anchors: [{ id: "details", heading: "Details" }] };
  expect(
    s.w.pageLocations.navigate({
      kind: "page",
      page: pageRef("document"),
      resource: { type: "document", id: "a" },
      section,
    }).ok,
  ).toBe(true);
  expect(s.w.pages.getContent()?.section).toEqual(section);
  expect(s.w.layout.listPanelInstances("side")).toHaveLength(0);
});
