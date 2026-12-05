import { expect, test } from "bun:test";
import { createResourceViewerFixture } from "../../model/controllers/resource-viewers/resource-viewer-test-fixture";
import { tabDragDestinations } from "./tab-drag-destinations";

test("dragging the Main page requires an open auxiliary destination", async () => {
  const { w, openMain } = createResourceViewerFixture({ tabs: false });
  await openMain("a");
  const id = w.pages.getContent()!.widgetId;
  for (const region of ["side", "secondary"] as const) {
    w.shell.setRegionOpen(region, false);
    expect(tabDragDestinations(w, id)).not.toContain(region);
    w.shell.setRegionOpen(region, true);
    expect(tabDragDestinations(w, id)).toContain(region);
  }
});

test("Main tabs can open closed auxiliary docks that accept the tab", async () => {
  const { w, openMain } = createResourceViewerFixture({ tabs: true });
  await openMain("a");
  const id = w.layout.getActivePanel("main")!.instanceId;
  for (const region of ["side", "secondary"] as const) {
    w.shell.setRegionOpen(region, false);
    expect(tabDragDestinations(w, id)).toContain(region);
  }
  w.movePanel(id, "side");
  expect(w.layout.getActivePanel("side")?.resource?.id).toBe("a");
});

test("auxiliary tabs can still move to Main or an available closed auxiliary panel", async () => {
  const { w, openSide, side } = createResourceViewerFixture();
  await openSide("a");
  w.shell.setRegionOpen("secondary", false);
  expect(tabDragDestinations(w, side().instanceId)).toContain("secondary");
  expect(tabDragDestinations(w, side().instanceId)).toContain("main");
});
