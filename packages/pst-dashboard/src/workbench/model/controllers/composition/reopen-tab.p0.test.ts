import { expect, test } from "bun:test";
import { createWorkbench } from "../../workbench-core";
import { createResourceViewerFixture, viewerPage } from "../resource-viewers/resource-viewer-test-fixture";
import { closeWorkbenchTab } from "./reopen-tab";

test("reopen latest tab restores closed conversations in reverse order in their panel", async () => {
  const { w, openSide, side } = createResourceViewerFixture();
  await openSide("one");
  await w.closePlacement(side().placementIdentity!);
  await openSide("two");
  await w.closePlacement(side().placementIdentity!);
  await w.commands.executeCommand("workbench.reopenClosedTab");
  expect(side()?.resource?.id).toBe("two");
  await w.commands.executeCommand("workbench.reopenClosedTab");
  expect(side()?.resource?.id).toBe("one");
});

test("reopen can target the most recently closed tab in a specific panel", async () => {
  const { w, openSide, side } = createResourceViewerFixture();
  const command = "workbench.reopenClosedTab";
  const close = async (id: string, region: "side" | "secondary") => {
    await openSide(id);
    if (region === "secondary") w.movePanel(side().instanceId, region);
    await w.closePlacement(w.layout.getActivePanel(region)!.placementIdentity!);
  };
  expect(w.commands.isCommandEnabled(command, undefined, { region: "secondary" })).toBe(false);
  await close("older", "secondary");
  await close("latest", "secondary");
  // Frequent closes in one panel leave the history of another panel available.
  for (let index = 0; index < 21; index++) await close(`side-${index}`, "side");

  await w.commands.executeCommand(command, undefined, { region: "secondary" });
  expect(w.layout.getActivePanel("secondary")?.resource?.id).toBe("latest");
  expect(side()).toBeUndefined();
  await w.commands.executeCommand(command);
  expect(side()?.resource?.id).toBe("side-20");
});

test("reopen can restore the last tab when closing it hid its panel", async () => {
  const w = createWorkbench();
  w.layout.registerWidget({ id: "notes", rendererId: "notes", region: "side", title: "Notes", closable: true });
  const panel = w.layout.openPanel("notes", { strategy: { kind: "persistent" } });
  w.shell.setRegionOpen("side", true);
  await closeWorkbenchTab(w, panel.instanceId);
  expect(w.shell.getRegionState("side").open).toBe(false);

  await w.commands.executeCommand("workbench.reopenClosedTab");
  expect(w.shell.getRegionState("side").open).toBe(true);
  expect(w.layout.getActivePanel("side")).toMatchObject({ panelId: "notes", tabRetention: "persistent" });
});

test("reopen restores a detached page tab after navigating away", async () => {
  const { w, openMain, other, side } = createResourceViewerFixture();
  await openMain("detached");
  w.movePanel(w.pages.getContent()!.widgetId, "side");
  other();
  await w.closePlacement(side().placementIdentity!);
  await w.commands.executeCommand("workbench.reopenClosedTab");
  expect(side()?.resource?.id).toBe("detached");
});

test("reopening a restored tab keeps the open page", async () => {
  const { harness, navigate, openFile } = await import("./placement-lifecycle-test-support");
  const saved = new Map();
  const first = harness(saved);
  await first.navigation.openPage(navigate("workspace-one"));
  await first.navigation.openPanel({ ...openFile("file"), open: "pin" });
  const w = harness(saved);
  await w.navigation.openPage(navigate("workspace-one"));
  await w.closePlacement(w.layout.getActivePanel("side")!.placementIdentity!);
  await w.navigation.openPage(navigate("workspace-two"));
  await w.commands.executeCommand("workbench.reopenClosedTab");
  expect(w.layout.getActivePanel("side")?.resource?.id).toBe("file");
  expect(w.pages.store.getState().location?.resource?.id).toBe("workspace-two");
});

test("quick repeated reopening reserves distinct history entries", async () => {
  const { w, openSide, side } = createResourceViewerFixture();
  for (const id of ["one", "two"]) {
    await openSide(id);
    await w.closePlacement(side().placementIdentity!);
  }
  await Promise.all([
    w.commands.executeCommand("workbench.reopenClosedTab"),
    w.commands.executeCommand("workbench.reopenClosedTab"),
  ]);
  expect(
    w.layout
      .listPanelInstances("side")
      .map((tab) => tab.resource?.id)
      .sort(),
  ).toEqual(["one", "two"]);
});

test("a queued reopen stays in its project", async () => {
  const { w, openSide, side } = createResourceViewerFixture();
  await openSide("note");
  await w.closePlacement(side().placementIdentity!);
  const pending = w.commands.executeCommand("workbench.reopenClosedTab");
  w.pageLocations.setProject("different-project");
  await expect(pending).rejects.toThrow("project");
  expect(side()).toBeUndefined();
  w.pageLocations.setProject("project");
  w.pageLocations.navigate({ kind: "page", page: viewerPage("home") });
  await w.commands.executeCommand("workbench.reopenClosedTab");
  expect(side()?.resource?.id).toBe("note");
});
