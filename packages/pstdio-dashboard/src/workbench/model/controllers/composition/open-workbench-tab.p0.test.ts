import { expect, test } from "bun:test";
import { createResourceViewerFixture } from "../resource-viewers/resource-viewer-test-fixture";
import { createWorkbenchTabTarget, openWorkbenchTab } from "./open-workbench-tab";

test("opens an inactive Main tab in an independent workbench", async () => {
  const source = createResourceViewerFixture({ tabs: true });
  const destination = createResourceViewerFixture({ tabs: true });
  await source.openMain("first");
  const first = source.w.layout.getLayout().regions.main.widgets.find((tab) => tab.resource?.id === "first")!;
  await source.openMain("second");

  const target = JSON.parse(JSON.stringify(createWorkbenchTabTarget(source.w, first, "main")));
  await openWorkbenchTab(destination.w, target);

  expect(destination.w.layout.getActivePanel("main")?.resource?.id).toBe("first");
  expect(source.w.layout.getActivePanel("main")?.resource?.id).toBe("second");
  expect(source.w.layout.getLayout().regions.main.widgets.map((tab) => tab.resource?.id)).toEqual(["first", "second"]);
});

test("opens a Side tab in an independent workbench", async () => {
  const source = createResourceViewerFixture();
  const destination = createResourceViewerFixture();
  await source.openSide("side-note");
  const tab = source.w.layout.getLayout().regions.side.widgets.find((item) => item.resource?.id === "side-note")!;

  const target = JSON.parse(JSON.stringify(createWorkbenchTabTarget(source.w, tab, "side")));
  await openWorkbenchTab(destination.w, target);

  expect(destination.side()?.resource?.id).toBe("side-note");
  expect(source.side()?.resource?.id).toBe("side-note");
});
