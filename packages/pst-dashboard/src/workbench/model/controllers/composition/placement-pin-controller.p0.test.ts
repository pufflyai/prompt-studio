import { expect, test } from "bun:test";
import { harness, navigate, openFile } from "./placement-lifecycle-test-support";

test("Keep Open pins a tab before another preview opens", async () => {
  const workbench = harness();
  await workbench.navigation.openTarget(navigate("alpha"));
  await workbench.navigation.openTarget(openFile("first"));
  workbench.pinPlacement(workbench.layout.getActivePanel("side")!.placementIdentity!);
  await workbench.navigation.openTarget(openFile("second"));
  expect(
    workbench.layout.getLayout().regions.side.widgets.map((item) => [item.resource?.id, item.tabRetention]),
  ).toEqual([
    ["second", "preview"],
    ["first", "persistent"],
  ]);
});
