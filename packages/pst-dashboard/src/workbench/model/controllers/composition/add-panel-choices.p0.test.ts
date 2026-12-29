import { expect, test } from "bun:test";
import type { PageSlotItem } from "pst-api-contracts/extension-kernel";
import { createWorkbench } from "../../workbench-core";
import { createOwnedAddablePanels } from "./owned-addable-panels";

const page = { kind: "page" as const, extensionId: "test", id: "tools" };
const fixture = (owner: "shell" | "mode", item: PageSlotItem) => {
  const w = createWorkbench();
  w.views.registerView({ id: "tool", title: "Tool", body: { kind: "react", render: () => null } });
  w.modes.registerMode({ id: "project", activate() {} });
  const placement = { id: "tool", region: "side" as const, item };
  if (owner === "shell") w.shellPlacements.registerPlacement(placement);
  if (owner === "mode")
    w.modePlacements.registerPlacement({
      ...placement,
      ref: { kind: "placement", extensionId: "test", id: "tool" },
      modeId: "project",
    });
  w.pages.registerPage({
    id: page.id,
    ref: page,
    path: "tools",
    modeId: "project",
  });
  w.pageLocations.setProject("project");
  if (owner !== "shell") w.pageLocations.navigate({ kind: "page", page });
  const choices = () =>
    createOwnedAddablePanels(w, {
      layout: w.layout.getLayout(),
      modeId: "project",
      region: "secondary",
      resource: { type: "tool", id: "one" },
    });
  return { w, choices };
};

test.each(["shell", "mode"] as const)("%s resource bindings require an explicit add action", (owner) => {
  const { choices } = fixture(owner, {
    kind: "binding",
    binding: {
      kinds: [{ kind: "resource-kind", id: "tool" }],
      view: { kind: "view", id: "tool" },
      cardinality: "many",
    },
  });
  expect(choices()).toEqual([]);
});

test("creation choices use the command presentation without renaming the resource renderer", async () => {
  const { w, choices } = fixture("mode", {
    kind: "binding",
    binding: {
      kinds: [{ kind: "resource-kind", id: "tool" }],
      view: { kind: "view", id: "tool" },
      cardinality: "many",
      add: { kind: "command", target: { command: { kind: "command", id: "create-tool" } } },
    },
  });
  let created = false;
  w.commands.registerCommand(
    { id: "create-tool", label: "New tool", icon: "Plus" },
    {
      execute: () => {
        created = true;
      },
    },
  );
  const choice = choices()[0]!;
  expect(choice.contribution).toMatchObject({ title: "New tool", icon: "Plus" });
  expect(w.layout.getWidget(choice.panelId)?.title).toBe("Tool");
  await choice.open!();
  expect(created).toBe(true);
});

test.each(["shell", "mode"] as const)("an open %s singleton is absent from other panels' choices", async (owner) => {
  const { w, choices } = fixture(owner, { kind: "view", view: { kind: "view", id: "tool" }, presence: "closed" });
  await choices()[0]!.open!();
  const tab = w.layout.getActivePanel("secondary")!;
  w.movePanel(tab.instanceId, "side");
  expect(choices()).toEqual([]);
  w.closePlacement(tab.placementIdentity!);
  expect(choices()).toHaveLength(1);
});

test("Add regions do not restrict where an open tab can move", async () => {
  const { w } = fixture("shell", { kind: "view", view: { kind: "view", id: "tool" }, presence: "open" });
  w.modePlacements.registerPlacement({
    id: "library",
    ref: { kind: "placement", extensionId: "test", id: "library" },
    modeId: "project",
    region: "side",
    addableIn: ["side"],
    item: { kind: "view", view: { kind: "view", id: "tool" }, presence: "closed" },
  });
  w.pageLocations.navigate({ kind: "page", page });
  const choices = (region: "side" | "secondary") => w.composition.panelsFor(region).addable;
  expect(choices("side")).toHaveLength(1);
  expect(choices("secondary")).toEqual([]);
  await choices("side")[0]!.open!();
  const tab = w.layout.getActivePanel("side")!;
  w.movePanel(tab.instanceId, "secondary");
  expect(w.layout.getActivePanel("secondary")?.instanceId).toBe(tab.instanceId);
  expect(choices("side")).toEqual([]);
  w.closePlacement(tab.placementIdentity!);
  expect(choices("side")).toHaveLength(1);
  expect(choices("secondary")).toEqual([]);
});
