import { expect, test } from "bun:test";
import { openDroppedPage } from "../../model/controllers/composition/panel-page-drop";
import {
  createResourceViewerFixture,
  viewerPage,
  viewerPanel,
  viewerResource,
} from "../../model/controllers/resource-viewers/resource-viewer-test-fixture";
import { viewerHostKey } from "../../model/controllers/resource-viewers/viewer-host-continuity";
import { createTreeNavigator } from "./tree-navigator";
import { createTreeTabDropHandler, openTreeTab, treePageTarget, treeTabTarget } from "./tree-tab-drop";

for (const [tabs, open] of [
  [false, undefined],
  [false, "pin"],
  [false, "preview"],
  [true, undefined],
  [true, "pin"],
  [true, "preview"],
] as const)
  test(`clicking a Sidenav resource opens its declared page presentation (tabs=${tabs}, open=${open})`, async () => {
    const { w } = createResourceViewerFixture({ tabs });
    const reader = w.pages.getPage("reader")!;
    if (reader.main.kind !== "view") throw new Error("Expected reader view");
    reader.main = { ...reader.main, cardinality: "one" };
    w.views.registerView({
      id: "sidenav",
      title: "Navigation",
      body: { kind: "tree", getBody: () => [], getChildren: () => [] },
    });
    expect(w.pages.store.getState().activePageId).toBe("home");
    expect(w.shell.getPanelPolicy("main").acceptsTabs).toBe(true);
    const opened = Promise.withResolvers<void>();
    const subscription = w.navigation.onDidOpenTarget(() => opened.resolve());
    const navigate = createTreeNavigator({
      workbench: w,
      treeViewId: "sidenav",
      isSidenav: true,
      onOpenResourceError: opened.reject,
    });
    navigate({
      nodeId: "note",
      intent: {
        id: "target",
        payload: { kind: "page", page: viewerPage("reader"), resource: viewerResource("note"), open },
      },
    });
    await opened.promise;
    subscription.dispose();
    expect(w.pages.store.getState().location).toMatchObject({ page: viewerPage("reader"), resource: { id: "note" } });
    expect(w.shell.getPanelPolicy("main").acceptsTabs).toBe(tabs);
  });

for (const attribute of ["data-workbench-panel-header", "data-workbench-tab-tray"])
  test(`dropping a Sidenav resource onto ${attribute} follows that surface's presentation`, () => {
    const { w } = createResourceViewerFixture();
    const previousDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
    const hit = {
      closest: (selector: string) => (selector.includes(`[${attribute}]`) ? hit : null),
      getAttribute: (name: string) => (name === attribute ? "main" : null),
    };
    Object.defineProperty(globalThis, "document", { configurable: true, value: { elementFromPoint: () => hit } });
    try {
      const drop = createTreeTabDropHandler(w);
      const payload = { kind: "page", page: viewerPage("reader"), resource: viewerResource("note") };
      expect(drop({ id: "note", label: "Note", navigationIntent: { id: "target", payload } }, { x: 0, y: 0 })).toBe(
        true,
      );
      if (attribute === "data-workbench-tab-tray") {
        expect(w.pages.store.getState().activePageId).toBe("home");
        expect(w.layout.getActivePanel("main")?.resource?.id).toBe("note");
      } else {
        expect(w.pages.store.getState().activePageId).toBe("reader");
        expect(w.pages.getContent()?.resource?.id).toBe("note");
      }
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
  for (const header of [false, true])
    test(`an explicit Main ${header ? "header" : "body"} drop overrides a link's Side default; compound=${compound}`, async () => {
      const { w, openSide } = createResourceViewerFixture();
      await openSide("linked");
      const link = {
        kind: "page" as const,
        page: viewerPage("reader"),
        resource: viewerResource("linked"),
        region: "side" as const,
        open: "preview" as const,
      };
      const input = compound ? { kind: "compound" as const, targets: [link] } : link;
      if (header) await openTreeTab(w, input, "main");
      else await openDroppedPage(w, treePageTarget(w, input)!);
      expect(w.layout.listPanelInstances("side")).toHaveLength(0);
      if (header) {
        expect(w.pages.store.getState().activePageId).toBe("home");
        expect(w.layout.getActivePanel("main")).toMatchObject({
          resource: { id: "linked" },
          tabRetention: "persistent",
        });
      } else expect(w.pages.getContent()?.resource?.id).toBe("linked");
    });

test("dropping a static page on Main opens it without a resource-tab intent", async () => {
  const { w, other } = createResourceViewerFixture();
  other();
  await openTreeTab(w, { kind: "page", page: viewerPage("home") }, "main");
  expect(w.pages.store.getState().location?.page).toEqual(viewerPage("home"));
});

test("dropping a single-resource page into Main tabs preserves its document and parent", async () => {
  const { w } = createResourceViewerFixture({ document: true });
  const page = w.pages.getPage("reader")!;
  if (page.main.kind !== "view") throw new Error("Expected reader view");
  page.main = { ...page.main, cardinality: "one" };
  const resource = { ...viewerResource("note"), metadata: { document: "notes.md" } };
  await openTreeTab(
    w,
    {
      kind: "page",
      page: viewerPage("reader"),
      resource,
      position: { line: 3 },
      parent: { kind: "page", page: viewerPage("home") },
    },
    "main",
  );
  expect(w.pages.store.getState().location?.page).toEqual(viewerPage("home"));
  expect(w.layout.getActivePanel("main")).toMatchObject({
    resource,
    position: { line: 3 },
    pageContext: { page: viewerPage("reader"), parent: { page: viewerPage("home") } },
  });
});

test("dropping two one-cardinality pages onto a tab strip keeps both as pinned resource tabs", async () => {
  const { w } = createResourceViewerFixture();
  const page = w.pages.getPage("reader")!;
  if (page.main.kind !== "view") throw new Error("Expected reader view");
  page.main = { ...page.main, cardinality: "one" };
  for (const id of ["first", "second"]) {
    await openTreeTab(w, { kind: "page", page: viewerPage("reader"), resource: viewerResource(id) }, "main");
  }
  expect(w.layout.listPanelInstances("main").map((tab) => [tab.resource?.id, tab.tabRetention])).toEqual([
    ["first", "persistent"],
    ["second", "persistent"],
  ]);
});

for (const tabs of [false, true])
  test(`opening an inserted view transfers it to its declared page (tabs=${tabs})`, async () => {
    const { w } = createResourceViewerFixture({ tabs });
    const target = { kind: "page" as const, page: viewerPage("reader"), resource: viewerResource("new") };
    await openTreeTab(w, target, "main");
    const original = w.layout.getActivePanel("main")!;
    const host = viewerHostKey(w, original.instanceId);
    await w.navigation.openPage(target);
    const activeId = w.pages.getContent()?.widgetId ?? w.layout.getActivePanel("main")!.instanceId;
    expect(w.pages.store.getState().activePageId).toBe("reader");
    expect(viewerHostKey(w, activeId)).toBe(host);
    const currentTabs = () => w.layout.listPanelInstances("main").filter((entry) => entry.resource?.id === "new");
    expect(currentTabs()).toHaveLength(tabs ? 1 : 0);
    await w.navigation.openPage({ page: viewerPage("home") });
    expect(currentTabs().some((entry) => entry.instanceId === original.instanceId)).toBe(false);
  });

const modeBackedLandingFixture = (ownTray = false) => {
  const { w } = createResourceViewerFixture();
  const landing = { ...viewerPanel, id: "landing" };
  const reader = w.pages.getPage("reader")!;
  w.modePlacements.registerPlacement({
    id: "landing",
    ref: landing,
    modeId: "project",
    region: "main",
    item: {
      kind: "binding",
      binding: { ...reader.resource!, view: { kind: "view", id: "reader" } },
    },
  });
  w.pages.registerPage({
    ...reader,
    id: "landing",
    ref: viewerPage("landing"),
    path: "landing",
    parentId: ownTray ? undefined : reader.parentId,
    panelView: undefined,
    main: { kind: "panels", landing },
  });
  return w;
};

test("opening a mode-backed landing moves the existing Main tab into that landing", async () => {
  const w = modeBackedLandingFixture();
  const target = { kind: "page" as const, page: viewerPage("reader"), resource: viewerResource("new") };
  await openTreeTab(w, target, "main");
  const original = w.layout.getActivePanel("main")!;
  const host = viewerHostKey(w, original.instanceId);
  const tabs = () => w.layout.listPanelInstances("main").filter((entry) => entry.resource?.id === "new");
  await w.navigation.openPage({ ...target, page: viewerPage("landing") });
  expect(w.pages.store.getState().activePageId).toBe("landing");
  expect(viewerHostKey(w, w.layout.getActivePanel("main")!.instanceId)).toBe(host);
  expect(tabs()).toHaveLength(1);
  expect(tabs()[0]?.tabRetention).toBe("persistent");
  await w.navigation.openPage({ page: viewerPage("home") });
  expect(tabs().some((entry) => entry.instanceId === original.instanceId)).toBe(false);
});

test("opening a mode-backed landing removes the same tab from its previous tray", async () => {
  const w = modeBackedLandingFixture(true);
  const target = { kind: "page" as const, page: viewerPage("landing"), resource: viewerResource("new") };
  await openTreeTab(w, target, "main");
  const original = w.layout.getActivePanel("main")!;
  const host = viewerHostKey(w, original.instanceId);
  await w.navigation.openPage(target);
  expect(w.pages.store.getState().activePageId).toBe("landing");
  expect(viewerHostKey(w, w.layout.getActivePanel("main")!.instanceId)).toBe(host);
  await w.navigation.openPage({ page: viewerPage("home") });
  expect(w.layout.listPanelInstances("main").some((entry) => entry.instanceId === original.instanceId)).toBe(false);
});

for (const destination of ["another", "other"])
  test(`a drop on the Home tray preserves the reader page after opening ${destination}`, async () => {
    const { w } = createResourceViewerFixture();
    w.pages.registerPage({ ...w.pages.getPage("home")!, id: "another", ref: viewerPage("another"), path: "another" });
    const page = w.pages.getPage("reader")!;
    if (page.main.kind !== "view") throw new Error("Expected reader view");
    page.main = { ...page.main, cardinality: "one" };
    await openTreeTab(
      w,
      {
        kind: "compound",
        targets: [
          { kind: "page", page: viewerPage(destination) },
          { kind: "page", page: viewerPage("reader"), resource: viewerResource("a") },
        ],
      },
      "main",
    );
    expect(w.pages.store.getState().activePageId).toBe("reader");
    expect(w.pages.getContent()?.resource?.id).toBe("a");
  });

test("a compound Main-body drop keeps its explicit full-page resource destination", async () => {
  const { w } = createResourceViewerFixture();
  const page = w.pages.getPage("reader")!;
  if (page.main.kind !== "view") throw new Error("Expected reader view");
  page.main = { ...page.main, cardinality: "one" };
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

for (const collection of [false, true]) {
  test(`dropping multiple resources pins each Main tab (collection=${collection})`, async () => {
    const { w } = createResourceViewerFixture({ tabs: true, collection });
    for (const id of ["first", "second"]) {
      await openTreeTab(w, { kind: "page", page: viewerPage("reader"), resource: viewerResource(id) }, "main");
    }
    expect(
      w.layout
        .listPanelInstances("main")
        .map((item) => item.resource?.id)
        .sort(),
    ).toEqual(["first", "second"]);
  });
}

test("dropping a compound note target opens its collection and note in Main", async () => {
  const { w } = createResourceViewerFixture({ tabs: true, collection: true });
  w.pages.registerPage({
    id: "notes",
    ref: viewerPage("notes"),
    path: "notes",
    modeId: "project",
    main: { kind: "panels" },
    slots: [
      {
        id: "note",
        region: "main",
        item: {
          kind: "binding",
          binding: {
            kinds: [{ kind: "resource-kind", extensionId: "example.readers", id: "record" }],
            view: { kind: "view", id: "reader" },
            cardinality: "many",
          },
        },
      },
    ],
  });
  const note = viewerResource("note");
  const target = {
    kind: "compound" as const,
    targets: [
      { kind: "page" as const, page: viewerPage("notes") },
      {
        kind: "panel" as const,
        panel: { kind: "page-slot" as const, page: viewerPage("notes"), id: "note" },
        resource: note,
        open: "pin" as const,
      },
    ],
  };
  await openTreeTab(w, target, "main");
  expect(w.pages.store.getState().location?.page).toEqual(viewerPage("notes"));
  expect(w.layout.listPanelInstances("main").some((tab) => tab.resource?.id === "note")).toBe(true);
});

test("dropping a panel resource row onto Main tabs opens its resource page instead of the panel", () => {
  const { w } = createResourceViewerFixture({ tabs: true });
  const resource = viewerResource("note");
  const target = treeTabTarget(w, { kind: "panel", panel: viewerPanel, resource, open: "preview" }, "main");
  expect(target).toMatchObject({ kind: "page", page: viewerPage("reader"), resource });
  expect(treeTabTarget(w, { kind: "panel", panel: viewerPanel, resource }, "side")).toMatchObject({
    kind: "panel",
    panel: viewerPanel,
    region: "side",
  });
});
