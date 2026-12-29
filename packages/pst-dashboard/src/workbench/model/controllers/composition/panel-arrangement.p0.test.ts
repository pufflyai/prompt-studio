import { expect, test } from "bun:test";
import { createWorkbench } from "../../workbench-core";
import { harness, navigate, openFile, panel, resource } from "./placement-lifecycle-test-support";

test("tab order survives navigation and a fresh workbench", async () => {
  const saved = new Map();
  const w = harness(saved);
  await w.navigation.openTarget(navigate("alpha"));
  for (const id of ["one", "two"]) await w.navigation.openTarget({ ...openFile(id), open: "pin" });
  await w.navigation.openTarget({ kind: "panel", panel, resource: resource("session"), open: "pin" });
  const tab = (id: string) => w.layout.listPanelInstances("side").find((item) => item.resource?.id === id)!.instanceId;
  w.movePanel(tab("session"), "side", { beforeWidgetId: tab("two") });
  w.movePanel(tab("one"), "side", "end");
  const order = (core: typeof w) => core.layout.listPanelInstances("side").map((item) => item.resource?.id);
  expect(order(w)).toEqual(["session", "two", "one"]);
  await w.navigation.openTarget(navigate("beta"));
  await w.navigation.openTarget(navigate("alpha"));
  expect(order(w)).toEqual(["session", "two", "one"]);
  const restored = harness(saved);
  await restored.navigation.openTarget(navigate("alpha"));
  expect(order(restored)).toEqual(["session", "two", "one"]);
});

test("opening an existing moved panel reveals its actual destination", async () => {
  const w = harness();
  await w.navigation.openTarget(navigate("alpha"));
  const target = { kind: "panel", panel, resource: resource("session"), open: "pin" } as const;
  await w.navigation.openTarget(target);
  const session = w.layout.getLayout().regions.side.widgets[0]!;
  w.movePanel(session.widgetId, "secondary");
  w.shell.setRegionOpen("secondary", false);
  w.sidePanel.setMode("closed");
  await w.navigation.openTarget(target);
  expect(w.layout.getLayout().regions.secondary.visible).toBe(true);
  expect(w.sidePanel.getMode()).toBe("closed");
  expect(w.layout.getLayout().regions.secondary.activeWidgetId).toBe(session.widgetId);
});

test("moving a preview preserves ownership, content identity and the page route", async () => {
  const w = harness();
  await w.navigation.openTarget(navigate("alpha"));
  await w.navigation.openTarget({ kind: "panel", panel, resource: resource("draft"), open: "preview" });
  const original = w.layout.getLayout().regions.side.widgets[0]!;
  const location = w.pages.store.getState().location;
  w.movePanel(original.widgetId, "secondary", "start");
  expect(w.layout.getLayout().regions.side.widgets).toEqual([]);
  expect(w.layout.getLayout().regions.secondary.widgets[0]).toMatchObject({
    widgetId: original.widgetId,
    placementIdentity: original.placementIdentity,
    resource: original.resource,
    pinned: true,
    tabRetention: "persistent",
  });
  expect(w.layout.getLayout().regions.secondary.activeWidgetId).toBe(original.widgetId);
  expect(w.pages.store.getState().location).toEqual(location);
  w.pinPlacement(original.placementIdentity!);
  w.pinPlacement(original.placementIdentity!, false);
  expect(w.layout.getLayout().regions.secondary.widgets[0]).toMatchObject({
    widgetId: original.widgetId,
    placementIdentity: original.placementIdentity,
    tabRetention: "preview",
  });
});

test("moving a location keeps the source's next tab selected", () => {
  const w = createWorkbench();
  for (const id of ["one", "two"]) {
    w.layout.registerPanel({ id, title: id, rendererId: id, region: "main" });
    w.layout.openWidget(id, { role: "location", resource: resource(id) });
  }
  const [first, second] = w.layout.getLayout().regions.main.widgets;
  expect(first).toBeDefined();
  expect(second).toBeDefined();
  w.movePanel(second!.widgetId, "secondary");
  expect(w.layout.getLayout().regions.main.activeWidgetId).toBe(first!.widgetId);
  expect(w.layout.getLayout().regions.secondary.activeWidgetId).toBe(second!.widgetId);
});

test("moving a singleton preserves its identity across every tab panel", async () => {
  const w = harness();
  w.modePlacements.registerPlacement({
    id: "notes",
    ref: { kind: "placement", extensionId: "test", id: "notes" },
    modeId: "edit",
    region: "secondary",
    addableIn: ["secondary", "side"],
    item: { kind: "view", view: { kind: "view", id: "editor" }, presence: "open" },
  });
  await w.navigation.openTarget(navigate("alpha"));
  const original = w.layout.getLayout().regions.secondary.widgets[0]!;
  expect(w.getPanelDestinations(original.widgetId)).toEqual(["secondary", "side"]);
  w.movePanel(original.widgetId, "side");
  expect(w.layout.getLayout().regions.side.widgets[0]?.widgetId).toBe(original.widgetId);
  expect(w.layout.getLayout().regions.secondary.widgets).toEqual([]);
});

test("moved tabs keep their chosen regions after navigation and reload", async () => {
  const saved = new Map();
  const w = harness(saved);
  await w.navigation.openTarget(navigate("alpha"));
  await w.navigation.openTarget(openFile("file"));
  await w.navigation.openTarget({ kind: "panel", panel, resource: resource("session"), open: "pin" });
  const file = w.layout.listPanelInstances("side").find((tab) => tab.resource?.id === "file")!;
  w.movePanel(file.instanceId, "secondary");
  await w.navigation.openTarget(navigate("beta"));
  await w.navigation.openTarget(navigate("alpha"));
  const restored = harness(saved);
  await restored.navigation.openTarget(navigate("alpha"));
  for (const core of [w, restored]) {
    expect(core.layout.getActivePanel("secondary")?.instanceId).toBe(file.instanceId);
    expect(core.layout.getActivePanel("side")?.resource?.id).toBe("session");
  }
});

test("unpinning keeps the preview before pinned tabs", async () => {
  const w = harness();
  await w.navigation.openTarget(navigate("alpha"));
  await w.navigation.openTarget(openFile("pinned"));
  const pinned = w.layout.getLayout().regions.side.widgets[0]!;
  w.pinPlacement(pinned.placementIdentity!);
  await w.navigation.openTarget(openFile("preview"));
  const preview = w.layout.getLayout().regions.side.widgets.find((tab) => tab.resource?.id === "preview")!;
  w.layout.reorderPanel(preview.widgetId, { beforeWidgetId: pinned.widgetId });
  w.pinPlacement(preview.placementIdentity!);
  w.pinPlacement(preview.placementIdentity!, false);
  expect(w.layout.getLayout().regions.side.widgets.map((t) => t.resource?.id)).toEqual(["preview", "pinned"]);
});

test("Add opens an active mode panel in the chosen region and reset restores its declared defaults", async () => {
  const w = harness();
  w.modePlacements.registerPlacement({
    id: "notes",
    ref: { kind: "placement", extensionId: "test", id: "notes" },
    modeId: "edit",
    region: "secondary",
    item: { kind: "view", view: { kind: "view", id: "editor" }, presence: "open" },
  });
  await w.navigation.openTarget(navigate("alpha"));
  const notes = w.layout.getLayout().regions.secondary.widgets[0]!;
  w.closePlacement(notes.placementIdentity!);
  const addable = w.composition.panelsFor("side").addable.find((p) => p.contribution.title === "editor")!;
  expect(addable).toBeDefined();
  await addable.open?.();
  expect(w.layout.getLayout().regions.side.widgets[0]?.placementIdentity).toEqual(notes.placementIdentity);
  w.resetLayout();
  expect(w.layout.getLayout().regions.secondary.widgets[0]?.placementIdentity).toEqual(notes.placementIdentity);
  expect(w.layout.getLayout().regions.side.widgets).toEqual([]);
});

test("reset clears shared auxiliary tabs even when another page created them", async () => {
  const saved = new Map();
  const w = harness(saved);
  await w.navigation.openTarget(navigate("alpha"));
  await w.navigation.openTarget(openFile("file"));
  const file = w.layout.getLayout().regions.side.widgets[0]!;
  w.pinPlacement(file.placementIdentity!);
  w.movePanel(file.widgetId, "secondary");
  await w.navigation.openTarget(navigate("beta"));
  await w.navigation.openTarget({ kind: "panel", panel, resource: resource("session"), open: "pin" });
  w.resetLayout();
  expect(w.layout.getLayout().regions.side.widgets).toEqual([]);
  await w.navigation.openTarget(navigate("alpha"));
  expect(w.layout.getLayout().regions.secondary.widgets).toEqual([]);
  expect(w.layout.getLayout().regions.side.widgets).toEqual([]);
});

test("first drop into a closed empty panel pins the tab without seeding content", async () => {
  const w = harness();
  await w.navigation.openTarget(navigate("alpha"));
  await w.navigation.openTarget({ kind: "panel", panel, resource: resource("draft"), open: "preview" });
  w.shell.setRegionOpen("secondary", false);
  const original = w.layout.getLayout().regions.side.widgets[0]!;
  expect(w.getPanelDestinations(original.widgetId)).toContain("secondary");
  w.movePanel(original.widgetId, "secondary");
  expect(w.layout.getLayout().regions.secondary.widgets).toEqual([
    { ...original, pinned: true, tabRetention: "persistent", relatedSource: undefined },
  ]);
  expect(w.shell.getRegionState("secondary").open).toBe(true);
  expect(w.shell.getRegionState("side").open).toBe(false);
});

test("dropping a preview in its own tray pins it and preserves the destination preview on later moves", async () => {
  const w = harness();
  await w.navigation.openTarget(navigate("alpha"));
  await w.navigation.openTarget({ kind: "panel", panel, resource: resource("draft"), open: "preview" });
  const draft = w.layout.getLayout().regions.side.widgets[0]!;
  w.movePanel(draft.widgetId, "side", "end");
  expect(w.layout.getLayout().regions.side.widgets[0]?.tabRetention).toBe("persistent");
  await w.navigation.openTarget({
    kind: "panel",
    panel,
    resource: resource("kept-preview"),
    open: "preview",
    region: "secondary",
  });
  const preview = w.layout.getLayout().regions.secondary.widgets[0]!;
  w.movePanel(draft.widgetId, "secondary", "start");
  expect(w.layout.getLayout().regions.secondary.widgets.map((tab) => tab.widgetId)).toEqual([
    preview.widgetId,
    draft.widgetId,
  ]);
  expect(w.layout.getLayout().regions.secondary.widgets[0]).toEqual(preview);
});

test("a drop onto closed Side opens attached even when its previous presentation floated", async () => {
  const w = harness();
  await w.navigation.openTarget(navigate("alpha"));
  await w.navigation.openTarget({ ...openFile("draft"), region: "secondary" });
  w.shell.setSidePanelPresentation("floating");
  w.shell.setRegionOpen("side", false);
  w.movePanel(w.layout.getLayout().regions.secondary.widgets[0]!.widgetId, "side");
  expect(w.shell.getSidePanelPresentation()).toBe("attached");
});
