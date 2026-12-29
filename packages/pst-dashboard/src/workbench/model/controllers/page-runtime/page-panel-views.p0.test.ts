import { expect, test } from "bun:test";
import { createWorkbench } from "../../workbench-core";

const fixture = (secondaryOpen = false) => {
  const w = createWorkbench({ defaultPanelOpenByRegionId: { secondary: secondaryOpen } });
  const page = { kind: "page" as const, extensionId: "example", id: "board" };
  w.modes.registerMode({ id: "project", activate() {} });
  for (const id of ["board", "other"])
    w.views.registerView({ id, title: id === "board" ? "Board" : id, body: { kind: "react", render: () => null } });
  const browser = { kind: "placement" as const, extensionId: "example", id: "board-browser" };
  w.modePlacements.registerPlacement({
    id: "example.placement.board-browser",
    ref: browser,
    modeId: "project",
    region: "side",
    item: { kind: "view", view: { kind: "view", id: "board" }, presence: "closed" },
  });
  w.pages.registerPage({
    id: "example.page.board",
    ref: page,
    title: "Board",
    path: "board",
    modeId: "project",
    view: { kind: "view", id: "board" },
    panelView: browser,
  });
  const other = { kind: "page" as const, extensionId: "example", id: "other" };
  w.pages.registerPage({
    id: "other",
    ref: other,
    path: "other",
    modeId: "project",
  });
  w.pageLocations.setProject("project");
  w.pageLocations.navigate({ kind: "page", page });
  return { w, page, other };
};

test("a page can offer its renderer as an independent singleton panel view", async () => {
  const { w, other } = fixture();
  expect(w.composition.panelsFor("main").addable).toEqual([]);
  const card = w.composition.panelsFor("side").addable.find((panel) => panel.contribution.title === "Board");
  expect(card).toBeDefined();
  await card!.open?.();
  const panel = w.layout.getActivePanel("side")!;
  expect(panel.viewId).toBe("board");
  expect(panel.placementIdentity?.kind).toBe("mode");
  expect(w.pages.getContent()?.viewId).toBe("board");
  expect(w.composition.panelsFor("secondary").addable).toEqual([]);
  w.pageLocations.navigate({ kind: "page", page: other });
  expect(w.layout.getActivePanel("side")?.instanceId).toBe(panel.instanceId);
  w.movePanel(panel.instanceId, "secondary");
  expect(w.layout.getActivePanel("secondary")?.instanceId).toBe(panel.instanceId);
  w.closePlacement(panel.placementIdentity!);
  expect(w.composition.panelsFor("side").addable).toHaveLength(1);
});
