import { expect, test } from "bun:test";
import {
  createResourceViewerFixture,
  viewerPage,
  viewerPanel,
  viewerResource,
} from "../resource-viewers/resource-viewer-test-fixture";
import { openDroppedPage, panelPageDropTarget } from "./panel-page-drop";

for (const region of ["side", "secondary"] as const)
  test(`a conversation in ${region} offers Main, opens its page there and closes its tab`, async () => {
    const { w, openSide, side } = createResourceViewerFixture();
    await w.navigation.openPage({ page: viewerPage("reader") });
    await openSide("conversation");
    const id = side().instanceId;
    if (region === "secondary") w.movePanel(id, region);
    expect(w.layout.getActivePanel(region)?.instanceId).toBe(id);
    expect(w.getPanelDestinations(id)).toContain("main");
    w.movePanel(id, "main");
    expect(w.pages.getContent()?.resource?.id).toBe("conversation");
    expect(w.layout.listPanelInstances(region)).toHaveLength(0);
  });

test("a related-resource shell tab returns to its owning page with document context", async () => {
  const { w, side } = createResourceViewerFixture({ document: true });
  const resource = { ...viewerResource("note"), metadata: { document: "notes.md" } };
  w.shellPlacements.registerPlacement({
    id: "related",
    region: "side",
    item: {
      kind: "binding",
      binding: {
        kinds: [{ kind: "resource-kind", extensionId: "example.readers", id: "record" }],
        view: { kind: "view", id: "reader" },
      },
    },
  });
  w.shellPlacements.openPlacement({
    placementId: "related",
    resource,
    open: "pin",
    location: {
      pageContext: { page: viewerPage("reader"), parent: { page: viewerPage("home") } },
      position: { line: 8, column: 3 },
    },
  });
  const id = side().instanceId;
  expect(panelPageDropTarget(w, id)).toMatchObject({ resource });
  w.movePanel(id, "main");
  expect(w.pages.store.getState().location).toMatchObject({
    page: viewerPage("reader"),
    resource,
    parent: { page: viewerPage("home") },
    position: { line: 8, column: 3 },
  });
  expect(w.layout.listPanelInstances("side")).toHaveLength(0);
});

test("an unsupported side resource is preserved when it has no page destination", async () => {
  const { w, openSide, side } = createResourceViewerFixture();
  await openSide("orphan");
  w.pages.getPage("reader")!.resource = undefined;
  const id = side().instanceId;
  expect(panelPageDropTarget(w, id)).toBeUndefined();
  expect(() => w.movePanel(id, "main")).toThrow("cannot move");
  expect(side().instanceId).toBe(id);
});

test("an invalid page drop leaves its already displayed resource open", async () => {
  const { w, openSide, side } = createResourceViewerFixture();
  await openSide("draft");
  const id = side().instanceId;
  expect(() =>
    openDroppedPage(w, { kind: "page", page: viewerPage("missing"), resource: viewerResource("draft") }),
  ).toThrow();
  expect(side()?.instanceId).toBe(id);
});

test.each([
  "Tickets",
  "Letter browser",
])("dropping the %s singleton panel opens its page without a resource", async (title) => {
  const { w } = createResourceViewerFixture();
  const page = viewerPage(title);
  const panel = { kind: "placement" as const, extensionId: "example.readers", id: title };
  w.modePlacements.registerPlacement({
    id: title,
    ref: panel,
    modeId: "project",
    region: "side",
    item: { kind: "view", view: { kind: "view", id: "browser" }, presence: "closed" },
  });
  w.pages.registerPage({
    id: title,
    ref: page,
    title,
    path: title,
    modeId: "project",
    panelView: panel,
    view: { kind: "view", id: "browser" },
  });
  await w.navigation.openPanel({ panel, region: "side" });
  const original = w.layout.getActivePanel("side")!;
  expect(panelPageDropTarget(w, original.instanceId)).toMatchObject({ page });
  w.movePanel(original.instanceId, "main");
  expect(w.pages.store.getState().location?.page).toEqual(page);
  expect(w.pages.getContent()?.viewId).toBe("browser");
  expect(w.layout.listPanelInstances("side")).toHaveLength(0);
});

test("a rejected compound drop preserves its Side resource", async () => {
  const { w, openSide, side } = createResourceViewerFixture();
  await openSide("draft");
  const original = side().instanceId;
  expect(() =>
    openDroppedPage(w, {
      kind: "compound",
      targets: [
        { kind: "page", page: viewerPage("other") },
        { kind: "panel", panel: viewerPanel, resource: viewerResource("draft", "unknown"), region: "main" },
      ],
    }),
  ).toThrow();
  expect(side()?.instanceId).toBe(original);
});
