import { describe, expect, test } from "bun:test";
import type { PageSlotItem } from "pst-api-contracts/extension-kernel";
import { createWorkbench } from "../../workbench-core";

describe("placement add command availability", () => {
  test.each(["shell", "mode", "page"] as const)("%s bindings only offer available add commands", (owner) => {
    const workbench = createWorkbench();
    let enabled = true;
    let visible = true;
    const args = { kind: "guide" };
    workbench.commands.registerCommand(
      { id: "open-guide", label: "Open guide", when: "guidesAvailable" },
      {
        execute: () => undefined,
        isEnabled: (input) => enabled && input === args,
        isVisible: (input) => visible && input === args,
      },
    );
    workbench.context.set("guidesAvailable", true);
    workbench.views.registerView({ id: "guide", title: "Guide", body: { kind: "react", render: () => null } });
    workbench.modes.registerMode({ id: "project", activate: () => undefined });
    const item: PageSlotItem = {
      kind: "binding",
      binding: {
        kinds: [{ kind: "resource-kind", id: "guide" }],
        view: { kind: "view", id: "guide" },
        cardinality: "many",
        add: { kind: "command", target: { command: { kind: "command", id: "open-guide" }, params: args } },
      },
    };
    const placement = { id: "guide", region: "side" as const, item };
    if (owner === "shell") workbench.shellPlacements.registerPlacement(placement);
    if (owner === "mode") {
      workbench.modePlacements.registerPlacement({
        ...placement,
        ref: { extensionId: "test", kind: "placement", id: "guide" },
        modeId: "project",
      });
    }
    const page = { extensionId: "test", kind: "page" as const, id: "start" };
    workbench.pages.registerPage({
      id: "start",
      ref: page,
      path: "",
      modeId: "project",
      main: { kind: "view", view: { kind: "view", id: "guide" }, cardinality: "one" },
      slots: owner === "page" ? [placement] : [],
    });
    workbench.pageLocations.setProject("preview");
    workbench.pageLocations.navigate({ kind: "page", page });
    const addable = () => workbench.composition.panelsFor("side").addable;
    expect(addable()).toHaveLength(1);
    expect(addable()[0]?.contribution.resourceKinds).toEqual(["guide"]);
    enabled = false;
    expect(addable()).toHaveLength(0);
    enabled = true;
    visible = false;
    expect(addable()).toHaveLength(0);
    visible = true;
    workbench.context.set("guidesAvailable", false);
    expect(addable()).toHaveLength(0);
    workbench.context.set("guidesAvailable", true);
    expect(addable()).toHaveLength(1);
  });
});

test("offers a mode's panels only while that mode is active", () => {
  const workbench = createWorkbench();
  workbench.views.registerView({ id: "chat", title: "Chat", body: { kind: "react", render: () => null } });
  workbench.modes.registerMode({ id: "project", activate: () => undefined });
  workbench.modes.registerMode({ id: "notes", activate: () => undefined });
  workbench.modePlacements.registerPlacement({
    id: "chat",
    ref: { extensionId: "test", kind: "placement", id: "chat" },
    modeId: "project",
    region: "side",
    item: { kind: "view", view: { kind: "view", id: "chat" }, presence: "closed" },
  });
  const addable = () => workbench.composition.panelsFor("side").addable;

  // Before any mode is active, no mode owns a panel.
  expect(addable()).toEqual([]);
  workbench.modes.setActiveMode("notes");
  expect(addable()).toEqual([]);

  workbench.modes.setActiveMode("project");
  expect(addable().map((panel) => panel.contribution.title)).toEqual(["Chat"]);
});

test("a tabbed page's Main offers only that page's tabs", () => {
  const workbench = createWorkbench();
  for (const id of ["terminal", "notes", "overview", "logs"])
    workbench.views.registerView({ id, title: id, body: { kind: "react", render: () => null } });
  workbench.layout.registerPanel({ id: "artifacts", title: "Artifacts", region: "main", rendererId: "artifacts" });
  workbench.layout.registerPanel({
    id: "files",
    title: "Files",
    region: "main",
    rendererId: "files",
    eligibleLocations: {},
  });
  workbench.modes.registerMode({
    id: "project",
    listAddablePanels: () => [{ panelId: "artifacts", region: "main" }],
    activate: () => undefined,
  });
  workbench.modePlacements.registerPlacement({
    id: "notes",
    ref: { extensionId: "test", kind: "placement", id: "notes" },
    modeId: "project",
    region: "side",
    item: { kind: "view", view: { kind: "view", id: "notes" }, presence: "closed" },
  });
  workbench.shellPlacements.registerPlacement({
    id: "terminal",
    region: "side",
    item: { kind: "view", view: { kind: "view", id: "terminal" }, presence: "closed" },
  });
  const page = { extensionId: "test", kind: "page" as const, id: "control" };
  workbench.pages.registerPage({
    id: "control",
    ref: page,
    path: "control",
    modeId: "project",
    main: { kind: "panels" },
    slots: ["overview", "logs"].map((id) => ({
      id,
      region: "main" as const,
      item: { kind: "view" as const, view: { kind: "view" as const, id }, presence: "closed" as const },
    })),
  });
  workbench.modes.setActiveMode("project");
  workbench.pageLocations.setProject("preview");
  workbench.pageLocations.navigate({ kind: "page", page });
  const titles = (region: "main" | "side" | "secondary") =>
    workbench.composition.panelsFor(region).addable.map((panel) => panel.contribution.title);

  expect(titles("main")).toEqual(["overview", "logs"]);
  for (const region of ["side", "secondary"] as const)
    expect(titles(region)).toEqual(expect.arrayContaining(["terminal", "notes", "Artifacts", "Files"]));
});
