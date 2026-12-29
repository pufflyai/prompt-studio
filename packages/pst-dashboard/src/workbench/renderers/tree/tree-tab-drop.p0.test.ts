import { expect, test } from "bun:test";
import { openDroppedPage } from "../../model/controllers/composition/panel-page-drop";
import {
  createResourceViewerFixture,
  viewerPage,
  viewerPanel,
  viewerResource,
} from "../../model/controllers/resource-viewers/resource-viewer-test-fixture";
import { createTreeTabDropHandler, openTreeTab, treePageTarget, treeTabTarget } from "./tree-tab-drop";

for (const attribute of ["data-workbench-panel-header", "data-workbench-panel"])
  test(`dropping a Sidenav resource onto Main's ${attribute} opens its page`, () => {
    const { w } = createResourceViewerFixture();
    const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    const hit = {
      closest: (selector: string) =>
        selector.split(", ").some((part) => [`[${attribute}]`, `[${attribute}="main"]`].includes(part)) ? hit : null,
      getAttribute: (name: string) => (name === attribute ? "main" : null),
    };
    Object.defineProperty(globalThis, "document", { configurable: true, value: { elementFromPoint: () => hit } });
    try {
      const drop = createTreeTabDropHandler(w);
      const payload = { kind: "page", page: viewerPage("reader"), resource: viewerResource("note") };
      expect(drop({ id: "note", label: "Note", navigationIntent: { id: "target", payload } }, { x: 0, y: 0 })).toBe(
        true,
      );
      expect(w.pages.store.getState().activePageId).toBe("reader");
      expect(w.pages.getContent()?.resource?.id).toBe("note");
    } finally {
      if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
      else Reflect.deleteProperty(globalThis, "document");
    }
  });

test("dropping a session row on the Side panel body opens it as a Side tab, as on the Side header", () => {
  const { w } = createResourceViewerFixture();
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const hit = {
    closest: (selector: string) => (selector.includes('[data-workbench-panel="side"]') ? hit : null),
    getAttribute: (name: string) => (name === "data-workbench-panel" ? "side" : null),
  };
  Object.defineProperty(globalThis, "document", { configurable: true, value: { elementFromPoint: () => hit } });
  try {
    const opened: unknown[] = [];
    w.navigation.openTarget = async (target) => {
      opened.push(target);
      return [];
    };
    const drop = createTreeTabDropHandler(w);
    const payload = { kind: "panel", panel: viewerPanel, resource: viewerResource("note") };
    expect(drop({ id: "note", label: "Note", navigationIntent: { id: "target", payload } }, { x: 0, y: 0 })).toBe(true);
    expect(opened).toMatchObject([{ kind: "panel", resource: { id: "note" }, region: "side" }]);
  } finally {
    if (previousDocument) Object.defineProperty(globalThis, "document", previousDocument);
    else Reflect.deleteProperty(globalThis, "document");
  }
});

for (const compound of [false, true])
  test(`an explicit Main drop overrides a link's Side default; compound=${compound}`, async () => {
    const { w, openSide } = createResourceViewerFixture();
    await openSide("linked");
    const link = {
      kind: "page" as const,
      page: viewerPage("reader"),
      resource: viewerResource("linked"),
      region: "side" as const,
      open: "preview" as const,
    };
    await openDroppedPage(w, treePageTarget(w, compound ? { kind: "compound", targets: [link] } : link)!);
    expect(w.layout.listPanelInstances("side")).toHaveLength(0);
    expect(w.pages.getContent()?.resource?.id).toBe("linked");
  });

test("a compound Main-body drop keeps its explicit full-page resource destination", async () => {
  const { w } = createResourceViewerFixture();
  const dropped = treePageTarget(w, {
    kind: "compound",
    targets: [
      { kind: "page", page: viewerPage("home") },
      { kind: "page", page: viewerPage("reader"), resource: viewerResource("a") },
    ],
  });
  if (dropped?.kind !== "compound") throw new Error("Expected compound body drop");
  await openDroppedPage(w, dropped);
  expect(w.pages.getContent()?.resource?.id).toBe("a");
});

for (const kind of ["panel", "page"] as const) {
  test(`dropping ${kind} entries into Side pins a tab for each resource`, async () => {
    const { w, side } = createResourceViewerFixture();
    for (const id of ["first", "second"]) {
      const resource = viewerResource(id);
      const target =
        kind === "panel" ? { kind, panel: viewerPanel, resource } : { kind, page: viewerPage("reader"), resource };
      await openTreeTab(w, target, "side");
    }
    expect(side().resource?.id).toBe("second");
    expect(w.layout.listPanelInstances("side").map((tab) => [tab.resource?.id, tab.pinned])).toEqual([
      ["first", true],
      ["second", true],
    ]);
  });
}

test("a panel resource row opens its page in Main and its panel in Side", () => {
  const { w } = createResourceViewerFixture();
  const resource = viewerResource("note");
  expect(treePageTarget(w, { kind: "panel", panel: viewerPanel, resource, open: "preview" })).toMatchObject({
    kind: "page",
    page: viewerPage("reader"),
    resource,
  });
  expect(treeTabTarget(w, { kind: "panel", panel: viewerPanel, resource }, "side")).toMatchObject({
    kind: "panel",
    panel: viewerPanel,
    region: "side",
  });
});
