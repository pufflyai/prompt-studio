import { expect, test } from "bun:test";
import type { WorkbenchPanelRegion } from "../../registries/layout/layout-types";
import type { PlacementIdentity } from "../../registries/layout/placement-identity";
import {
  createResourceViewerFixture,
  viewerPage,
  viewerPanel,
  viewerResource,
} from "../resource-viewers/resource-viewer-test-fixture";
import { movePageContent } from "./page-content-move";
import { panelPageDropTarget } from "./panel-page-drop";
import { closeWorkbenchTab, reopenClosedTabCommandId } from "./reopen-tab";

type Workbench = ReturnType<typeof createResourceViewerFixture>["w"];
const blue = viewerResource("blue");
const open = (w: Workbench, id: string, region: WorkbenchPanelRegion) =>
  w.navigation.openPanel({ panel: viewerPanel, resource: viewerResource(id), region });
const shown = (w: Workbench, region: WorkbenchPanelRegion) => w.layout.getActivePanel(region)!;
const select = (w: Workbench, identity: PlacementIdentity | undefined, viewTab: string) =>
  w.modePlacements.updatePlacement(identity!, { viewTab });

test("an item keeps its section in another panel, and the next item starts with its own", async () => {
  const { w } = createResourceViewerFixture();
  await open(w, "blue", "side");
  select(w, shown(w, "side").placementIdentity, "history");
  await open(w, "blue", "side");
  expect(shown(w, "side").viewTab).toBe("history");
  await open(w, "blue", "secondary");
  expect(shown(w, "secondary").viewTab).toBe("history");
  await open(w, "red", "secondary");
  expect(shown(w, "secondary")).toMatchObject({ resource: { id: "red" }, viewTab: undefined });
});

test("a closed tab reopens on its section", async () => {
  const { w } = createResourceViewerFixture();
  await open(w, "blue", "side");
  const { instanceId, placementIdentity } = shown(w, "side");
  select(w, placementIdentity, "history");
  closeWorkbenchTab(w, instanceId, placementIdentity);
  await w.commands.executeCommand(reopenClosedTabCommandId);
  expect(shown(w, "side")).toMatchObject({ resource: { id: "blue" }, viewTab: "history" });
});

test("a page link opens the section it names, or the default one", async () => {
  const { w } = createResourceViewerFixture();
  await open(w, "blue", "side");
  const link = { kind: "page" as const, page: viewerPage("reader"), resource: blue, region: "side" as const };
  for (const tab of ["history", undefined]) {
    await w.navigation.openTarget({ ...link, tab }, { projectId: "project" });
    expect(shown(w, "side")).toMatchObject({ resource: { id: "blue" }, viewTab: tab });
  }
});

test("a page that opens in a panel keeps its section", async () => {
  const { w } = createResourceViewerFixture({ homePage: true });
  w.pageLocations.navigate({ kind: "page", page: viewerPage("reader"), resource: blue, tab: "history" });
  await open(w, "blue", "side");
  expect(shown(w, "side").viewTab).toBe("history");
});

test("a page without a panel of its own keeps its section when it moves to Side, and a link opens the default one", async () => {
  const plain = viewerPage("plain");
  const { w } = createResourceViewerFixture({
    homePage: true,
    registerPages: (core) =>
      core.pages.registerPage({
        id: "plain",
        ref: plain,
        title: "Plain",
        path: "plain",
        modeId: "project",
        parentId: "home",
        resource: { kinds: [{ kind: "resource-kind", extensionId: "example.readers", id: "note" }] },
        view: { kind: "view", id: "reader" },
      }),
  });
  const note = viewerResource("n1", "note");
  const link = { kind: "page" as const, page: plain, resource: note };
  w.pageLocations.navigate({ ...link, tab: "history" });
  movePageContent(w, "side", "end");
  expect(shown(w, "side")).toMatchObject({ resource: { id: "n1" }, viewTab: "history" });

  w.pageLocations.navigate({ ...link, tab: "history" });
  await w.navigation.openTarget({ ...link, region: "side" }, { projectId: "project" });
  expect(shown(w, "side")).toMatchObject({ resource: { id: "n1" }, viewTab: undefined });
});

test("a panel hands its section only to a page with the same view", async () => {
  const same = createResourceViewerFixture({ homePage: true }).w;
  await open(same, "blue", "side");
  select(same, shown(same, "side").placementIdentity, "history");
  expect(panelPageDropTarget(same, shown(same, "side").instanceId)).toMatchObject({ tab: "history" });

  // The panel of this page shows another view, with sections of its own.
  const kinds = [{ kind: "resource-kind" as const, extensionId: "example.readers", id: "note" }];
  const summary = { ...viewerPanel, id: "summary" };
  const other = createResourceViewerFixture({
    registerPages: (core) => {
      core.modePlacements.registerPlacement({
        id: "summary",
        ref: summary,
        modeId: "project",
        region: "side",
        item: { kind: "binding", binding: { kinds, view: { kind: "view", id: "browser" } } },
      });
      core.pages.registerPage({
        id: "note",
        ref: viewerPage("note"),
        path: "note",
        modeId: "project",
        parentId: "home",
        resource: { kinds },
        view: { kind: "view", id: "reader" },
        panelView: summary,
      });
    },
  }).w;
  await other.navigation.openPanel({ panel: summary, resource: viewerResource("n1", "note"), region: "side" });
  select(other, shown(other, "side").placementIdentity, "history");
  const target = panelPageDropTarget(other, shown(other, "side").instanceId);
  expect(target).toMatchObject({ kind: "page", resource: { id: "n1" } });
  expect(target?.tab).toBeUndefined();
});

test("a tab that the app opens by itself saves its section too", () => {
  const { w } = createResourceViewerFixture();
  w.shellPlacements.registerPlacement({
    id: "related",
    region: "side",
    item: w.modePlacements.getPlacement(viewerPanel)!.item,
  });
  const identity = w.shellPlacements.openPlacement({
    placementId: "related",
    resource: blue,
    open: "preview",
  });
  w.shellPlacements.updatePlacement(identity, { viewTab: "history" });
  expect(shown(w, "side").viewTab).toBe("history");
  w.shellPlacements.updatePlacement(identity, { viewTab: undefined });
  expect(shown(w, "side").viewTab).toBeUndefined();
});

test("a panel without an item saves its section", () => {
  const { w } = createResourceViewerFixture();
  w.shellPlacements.registerPlacement({
    id: "fixed",
    region: "side",
    item: { kind: "view", view: { kind: "view", id: "browser" }, presence: "closed" },
  });
  const identity = w.shellPlacements.openPlacement({ placementId: "fixed" });
  w.shellPlacements.updatePlacement(identity, { viewTab: "history" });
  expect(shown(w, "side").viewTab).toBe("history");
});
