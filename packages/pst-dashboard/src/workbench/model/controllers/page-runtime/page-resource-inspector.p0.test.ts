import { expect, test } from "bun:test";
import { modePanelFixture } from "./mode-panel-state.fixture";

test("removing the routed resource preserves a different pinned Side tab", () => {
  const s = modePanelFixture();
  s.open("a", "side", "pin");
  s.w.shell.setRegionOpen("side", true);
  s.navigate("document", "b");
  s.w.pageLocations.removeResource({ type: "document", id: "b" }, []);
  expect(s.ids("side")).toEqual(["a"]);
  expect(s.w.shell.getRegionState("side").open).toBe(true);
});
