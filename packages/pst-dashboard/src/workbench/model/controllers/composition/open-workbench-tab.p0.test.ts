import { expect, test } from "bun:test";
import { createResourceViewerFixture } from "../resource-viewers/resource-viewer-test-fixture";
import { createWorkbenchTabTarget, openWorkbenchTab } from "./open-workbench-tab";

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
