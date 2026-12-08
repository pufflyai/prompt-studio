import { expect, test } from "bun:test";
import { createWorkbench } from "../../workbench-core";
import { shortcutDisplayKeys } from "./shortcut-menu";

const setup = () => {
  const core = createWorkbench({ initialSidePanelMode: "attached" });
  core.modes.registerMode({ id: "keyboard-test", activate() {} });
  core.modes.setActiveMode("keyboard-test");
  core.layout.registerWidget({
    id: "ticket",
    title: "Ticket",
    region: "main",
    rendererId: "test",
    closable: true,
    singleton: false,
    reuse: "none",
  });
  const ticket = (id: string, region: "main" | "secondary" | "side" = "main") => {
    core.layout.setRegionVisible(region, true);
    return core.layout.openWidget("ticket", {
      region,
      role: "location",
      tabRetention: "persistent",
      resource: { type: "ticket", id, label: id },
    });
  };
  return { core, ticket };
};

test("previous tab from an unnumbered panel selects the last numbered tab", () => {
  const { core, ticket } = setup();
  ticket("first");
  const last = ticket("last", "secondary");
  core.layout.registerWidget({
    id: "single",
    title: "Single view",
    region: "side",
    rendererId: "test",
    closable: false,
  });
  core.layout.setRegionVisible("side", true);
  const single = core.layout.openWidget("single", { region: "side" });
  core.keyboard.open();
  core.keyboard.selectPresentation(single.widgetId);
  core.keyboard.nextTab(-1);
  expect(core.keyboard.store.getState().selectedId).toBe(last.widgetId);
});

test("direct shortcuts preserve the live view and resource context", () => {
  const { core } = setup();
  core.context.set("workbench.view.id", "ticket-editor");
  core.context.set("workbench.resource.type", "ticket");
  core.commands.registerCommand({ id: "contextual-direct", label: "Direct" }, { execute() {} });
  core.keybindings.registerKeybinding({
    id: "contextual-direct",
    action: { kind: "command", commandId: "contextual-direct" },
    keybinding: "Alt+K",
    when: 'workbench.view.id == "ticket-editor" && workbench.resource.type == "ticket"',
  });
  expect(core.keyboard.catalog().find((entry) => entry.id === "contextual-direct")?.disabled).toBe(false);
});

test("layer-only assignments validate the retained direct chord", async () => {
  const { core } = setup();
  core.commands.registerCommand({ id: "direct", label: "Direct" }, { execute() {} });
  core.keybindings.registerKeybinding({
    id: "direct",
    action: { kind: "command", commandId: "direct" },
    keybinding: "Alt+K",
  });
  await expect(core.keyboard.setAssignment("direct", { layer: "go" })).rejects.toThrow("Layer shortcuts");
  expect(core.keyboard.getAssignment("direct")).toBeUndefined();
});

test("catalog observers refresh when menus or navigation action contributions change", () => {
  const { core } = setup();
  core.commands.registerCommand({ id: "known", label: "Known" }, { execute() {} });
  let updates = 0;
  core.keyboard.store.subscribe(() => {
    updates++;
  });
  core.layout.registerMenuItem(["test"], { commandId: "known" });
  expect(updates).toBeGreaterThan(0);
  updates = 0;
  core.navigationTrees.registerContribution({
    id: "late",
    owner: { kind: "mode", id: "keyboard-test", extensionId: "test" },
    sourceExtensionId: "test",
    declarationIndex: 0,
    getSections: () => [],
    listActions: () => [{ label: "Known", action: { kind: "command", commandId: "known" } }],
  });
  expect(updates).toBeGreaterThan(0);
});

test("Current view selects between resources in every visible panel instead of using focus", async () => {
  const { core, ticket } = setup();
  ticket("A");
  ticket("B", "secondary");
  const changed: string[] = [];
  core.commands.registerCommand(
    { id: "ticket.status", label: "Change ticket status" },
    {
      execute: (_args, context) => {
        changed.push(context?.resource?.id ?? "missing");
      },
    },
  );
  core.keybindings.registerKeybinding({
    id: "ticket-status",
    action: { kind: "command", commandId: "ticket.status" },
    keybinding: "S",
    layer: "current",
    targetScope: "resource",
  });
  core.keyboard.open();
  await core.keyboard.press("a");
  await core.keyboard.press("s");
  expect(changed).toEqual([]);
  expect(core.keyboard.store.getState().selection?.choices).toHaveLength(2);
  await core.keyboard.choose("2");
  expect(changed).toEqual(["B"]);
  expect(core.keyboard.store.getState().active).toBe(false);
});

test("same-resource mutations run once, while panel-local actions keep distinct targets", async () => {
  const { core, ticket } = setup();
  ticket("A");
  ticket("A", "secondary");
  let calls = 0;
  core.commands.registerCommand(
    { id: "ticket.status", label: "Status" },
    {
      execute: () => {
        calls++;
      },
    },
  );
  core.keybindings.registerKeybinding({
    id: "status",
    action: { kind: "command", commandId: "ticket.status" },
    keybinding: "S",
    layer: "current",
    targetScope: "resource",
  });
  core.keybindings.registerKeybinding({
    id: "panel",
    action: { kind: "command", commandId: "ticket.status" },
    keybinding: "P",
    layer: "current",
    targetScope: "panel",
  });
  core.keyboard.open();
  await core.keyboard.press("a");
  await core.keyboard.press("s");
  expect(calls).toBe(1);
  core.keyboard.open();
  await core.keyboard.press("a");
  await core.keyboard.press("p");
  expect(core.keyboard.store.getState().selection?.choices).toHaveLength(2);
});

test("selectors freeze identities and never transfer a disappearing target's key", async () => {
  const { core, ticket } = setup();
  ticket("A");
  const removed = ticket("B", "secondary");
  const changed: string[] = [];
  core.commands.registerCommand(
    { id: "status", label: "Status" },
    {
      execute: (_args, context) => {
        changed.push(context?.resource?.id ?? "");
      },
    },
  );
  core.keybindings.registerKeybinding({
    id: "status",
    action: { kind: "command", commandId: "status" },
    keybinding: "S",
    layer: "current",
    targetScope: "resource",
  });
  core.keyboard.open();
  await core.keyboard.press("a");
  await core.keyboard.press("s");
  core.layout.closeWidget(removed.widgetId);
  ticket("C", "secondary");
  await core.keyboard.choose("2");
  expect(changed).toEqual([]);
  expect(core.keyboard.store.getState().message).toContain("available");
});

test("global numbers follow spatial placement and compact after moves and closure", () => {
  const { core, ticket } = setup();
  const a = ticket("A");
  const b = ticket("B");
  ticket("C", "secondary");
  ticket("D", "side");
  expect(core.keyboard.listTabs().map((tab) => tab.resource?.id)).toEqual(["A", "B", "D", "C"]);
  core.layout.closeWidget(a.widgetId);
  expect(core.keyboard.listTabs().map((tab) => tab.number)).toEqual([1, 2, 3]);
  core.movePanel(b.widgetId, "side");
  expect(core.keyboard.listTabs().map((tab) => tab.resource?.id)).toEqual(["D", "B", "C"]);
});

test("programmatic tab selection stays outside shortcut mode while keyboard navigation remains sticky", async () => {
  const { core, ticket } = setup();
  ticket("A");
  ticket("B", "secondary");
  await core.keyboard.selectTab(2);
  expect(core.keyboard.store.getState().active).toBe(false);
  core.keyboard.open();
  await core.keyboard.invoke("workbench.keyboard.ArrowRight");
  expect(core.layout.getLayout().activeWidgetId).toBe(core.keyboard.listTabs()[0]?.id);
  expect(core.keyboard.store.getState().active).toBe(true);
  await core.keyboard.invoke("workbench.keyboard.ArrowLeft");
  expect(core.keyboard.store.getState().selectedRegion).toBe("secondary");
  await core.keyboard.press("Enter");
  expect(core.keyboard.store.getState().active).toBe(false);
  expect(core.focus.getActiveRegion()).toBe("secondary");
});

test("a numbered tab chord selects that tab without entering shortcut mode", async () => {
  const { core, ticket } = setup();
  const first = ticket("A");
  ticket("B");
  await core.commands.executeCommand("workbench.keyboard.selectTab", { number: 1 });
  expect(core.layout.getLayout().activeWidgetId).toBe(first.widgetId);
  expect(core.keyboard.store.getState().active).toBe(false);
  expect(core.focus.getActiveRegion()).toBe("main");
});

test("in shortcut mode, plain digits select numbered tabs and Enter finishes in that tab", async () => {
  const { core, ticket } = setup();
  ticket("A");
  const second = ticket("B");
  core.keyboard.open();
  await core.keyboard.press("2");
  expect(core.layout.getLayout().activeWidgetId).toBe(second.widgetId);
  expect(core.keyboard.store.getState().active).toBe(true);
  await core.keyboard.press("Enter");
  expect(core.keyboard.store.getState().active).toBe(false);
  expect(core.focus.getActiveRegion()).toBe("main");
});

test.each(["", "g", "v"])("plain digits select numbered tabs from any navigation prefix: %s", async (prefix) => {
  const { core, ticket } = setup();
  const first = ticket("A");
  const second = ticket("B", "secondary");
  core.layout.activateWidget(first.widgetId);
  core.keyboard.open();
  for (const key of prefix) await core.keyboard.press(key);
  await core.keyboard.press("2");
  expect(core.layout.getLayout().activeWidgetId).toBe(second.widgetId);
  expect(core.keyboard.store.getState().message).toBe("");
  expect(core.keyboard.store.getState().active).toBe(true);
});

test("create actions sharing a resource initial split into stable numbered choices", async () => {
  const { core } = setup();
  const created: string[] = [];
  for (const resource of ["artifact", "analysis"]) {
    const id = `create-${resource}`;
    core.commands.registerCommand(
      { id, label: `Create ${resource}` },
      {
        execute: () => {
          created.push(resource);
        },
      },
    );
    core.keybindings.registerKeybinding({
      action: { kind: "command", commandId: id },
      layer: "create",
      keybinding: "A",
    });
  }
  core.keyboard.open();
  await core.keyboard.press("c");
  await core.keyboard.press("a");
  expect(core.keyboard.store.getState().selection?.choices.map((choice) => choice.label)).toEqual([
    "Create analysis",
    "Create artifact",
  ]);
  const catalog = core.keyboard.catalog();
  const analysis = catalog.find((entry) => entry.label === "Create analysis")!;
  expect(shortcutDisplayKeys(analysis, "Alt+Shift+Space", catalog)).toEqual(["Alt+Shift+Space", "C", "A", "1"]);
  core.commands.registerCommand({ id: "another", label: "Create a chart" }, { execute() {} });
  core.keybindings.registerKeybinding({
    action: { kind: "command", commandId: "another" },
    layer: "create",
    keybinding: "A",
  });
  await core.keyboard.press("1");
  expect(created).toEqual(["analysis"]);
});

test("a completed contributed action exits mode before accepting more shortcut keys", async () => {
  const { core } = setup();
  let calls = 0;
  core.commands.registerCommand(
    { id: "test", label: "Test" },
    {
      execute: () => {
        calls++;
      },
    },
  );
  core.keybindings.registerKeybinding({
    id: "sticky",
    action: { kind: "command", commandId: "test" },
    layer: "settings",
    keybinding: "T",
    sticky: true,
  });
  core.keyboard.open();
  await core.keyboard.press("s");
  await core.keyboard.press("t");
  await core.keyboard.press("t");
  expect(calls).toBe(1);
  expect(core.keyboard.store.getState().active).toBe(false);
});

test("user bindings persist through the preference adapter and reset removes the override", async () => {
  const values = new Map<string, import("../../registries/preferences/preference-registry").PreferenceValue>();
  const persistence = {
    getValue: (key: string) => values.get(key),
    setValue: (key: string, value: import("../../registries/preferences/preference-registry").PreferenceValue) => {
      values.set(key, value);
    },
  };
  const first = createWorkbench({ preferencePersistence: persistence });
  await first.keyboard.setAssignment("test", { keybinding: "Alt+F12" });
  const second = createWorkbench({ preferencePersistence: persistence });
  expect(second.keyboard.getAssignment("test")).toEqual({ keybinding: "Alt+F12" });
  await second.keyboard.resetAssignment("test");
  expect(second.keyboard.getAssignment("test")).toBeUndefined();
});

test("rebinding rejects direct collisions and prefix aliases without changing saved values", async () => {
  const { core } = setup();
  await expect(
    core.keyboard.setAssignment("workbench.keyboard.tab.1", { keybinding: "Alt+Shift+Space" }),
  ).rejects.toThrow("assigned");
  expect(core.keyboard.getAssignment("workbench.keyboard.tab.1")).toBeUndefined();
  await core.keyboard.setAlias("one", "P");
  await expect(core.keyboard.setAlias("two", "PL")).rejects.toThrow("prefix");
});

test("personal shortcuts reject a named key already assigned as a physical key", async () => {
  const { core } = setup();
  core.commands.registerCommand({ id: "physical-action", label: "Physical action" }, { execute() {} });
  core.keybindings.registerKeybinding({
    id: "physical",
    action: { kind: "command", commandId: "physical-action" },
    keybinding: "Alt+[F9]",
  });
  await expect(core.keyboard.setAssignment("workbench.keyboard.tab.1", { keybinding: "Alt+F9" })).rejects.toThrow(
    "Physical action",
  );
  core.keybindings.registerKeybinding({
    id: "physical-letter",
    action: { kind: "command", commandId: "physical-action" },
    keybinding: "Alt+[KeyB]",
  });
  await expect(core.keyboard.setAssignment("workbench.keyboard.tab.1", { keybinding: "Alt+B" })).rejects.toThrow(
    "Physical action",
  );
  await expect(core.keyboard.setAssignment("workbench.keyboard.tab.2", { keybinding: "Alt+!" })).rejects.toThrow(
    "assigned",
  );
});

test("German Shift+7 shares the Help event, while question mark and shifted slash remain distinct", async () => {
  const { core } = setup();
  for (const [id, keybinding] of [
    ["help-symbol", "Mod+/"],
    ["question-mark", "Alt+?"],
  ] as const) {
    core.commands.registerCommand({ id, label: id }, { execute() {} });
    core.keybindings.registerKeybinding({ id, action: { kind: "command", commandId: id }, keybinding });
  }
  await expect(core.keyboard.setAssignment("custom-digit", { keybinding: "Mod+Shift+7" })).rejects.toThrow("assigned");
  // The number-seven tab binding also legitimately owns shifted slash on German keyboards.
  await core.keyboard.setAssignment("workbench.keyboard.tab.7", { disabled: true });
  await core.keyboard.setAssignment("custom-slash", { keybinding: "Alt+Shift+/" });
  expect(core.keyboard.getAssignment("custom-slash")?.keybinding).toBe("Alt+Shift+/");
});

test("logical punctuation cannot replace an occupied keypad operator", async () => {
  const { core } = setup();
  core.commands.registerCommand({ id: "keypad-add", label: "Keypad add" }, { execute() {} });
  core.keybindings.registerKeybinding({
    id: "keypad-add",
    action: { kind: "command", commandId: "keypad-add" },
    keybinding: "Alt+[NumpadAdd]",
  });
  await expect(core.keyboard.setAssignment("workbench.keyboard.tab.1", { keybinding: "Alt++" })).rejects.toThrow(
    "Keypad add",
  );
});

test("physical presets at distinct key positions can restore their defaults", async () => {
  const { core } = setup();
  for (const [id, code] of [
    ["keypad", "Numpad1"],
    ["row", "Digit1"],
  ] as const) {
    core.commands.registerCommand({ id, label: id }, { execute() {} });
    core.keybindings.registerKeybinding({
      id,
      action: { kind: "command", commandId: id },
      keybinding: `Alt+[${code}]`,
    });
  }
  await core.keyboard.setAssignment("keypad", { keybinding: "Alt+F9" });
  await core.keyboard.resetAssignment("keypad");
  expect(core.keyboard.getAssignment("keypad")).toBeUndefined();
});

test("personal shortcuts reject browser-owned keys", async () => {
  const { core } = setup();
  await expect(core.keyboard.setAssignment("workbench.keyboard.tab.1", { keybinding: "Mod+W" })).rejects.toThrow(
    "Close browser tab",
  );
  await expect(core.keyboard.setAssignment("workbench.keyboard.tab.1", { keybinding: "Mod++" })).rejects.toThrow(
    "Zoom in",
  );
});

test("concurrent saves preserve both shortcut assignments through async persistence", async () => {
  const values = new Map<string, import("../../registries/preferences/preference-registry").PreferenceValue>();
  const core = createWorkbench({
    preferencePersistence: {
      getValue: (key) => values.get(key),
      setValue: async (key, value) => {
        await Promise.resolve();
        values.set(key, value);
      },
    },
  });
  const first = "workbench.keyboard.tab.1";
  const second = "workbench.keyboard.tab.2";
  const firstSave = core.keyboard.setAssignment(first, { keybinding: "Alt+F8" });
  const secondSave = core.keyboard.setAssignment(second, { keybinding: "Alt+F9" });
  const duplicate = core.keyboard.setAssignment("workbench.keyboard.tab.3", { keybinding: "Alt+F9" });
  const rejected = expect(duplicate).rejects.toThrow("Already assigned");
  await Promise.all([firstSave, secondSave, rejected, core.dispose()]);
  const saved = createWorkbench({
    preferencePersistence: { getValue: (key) => values.get(key), setValue() {} },
  });
  expect(saved.keyboard.getAssignment(first)).toEqual({ keybinding: "Alt+F8" });
  expect(saved.keyboard.getAssignment(second)).toEqual({ keybinding: "Alt+F9" });
  await saved.dispose();
});

test("personal shortcuts cannot claim keys used in another view or restore an occupied default", async () => {
  const { core } = setup();
  const tab = "workbench.keyboard.tab.1";
  const other = "context-action";
  core.commands.registerCommand({ id: other, label: "Context action" }, { execute() {} });
  core.keybindings.registerKeybinding({
    id: other,
    action: { kind: "command", commandId: other },
    keybinding: "Alt+F8",
    when: "otherView",
  });
  await expect(core.keyboard.setAssignment(tab, { keybinding: "Alt+F8" })).rejects.toThrow("Context action");
  await core.keyboard.setAssignment(tab, { keybinding: "Alt+F9" });
  await core.keyboard.setAssignment(other, { keybinding: "Alt+Shift+1" });
  await expect(core.keyboard.resetAssignment(tab)).rejects.toThrow("Context action");
  expect(core.keyboard.getAssignment(tab)?.keybinding).toBe("Alt+F9");
  await core.keyboard.resetAssignment(other);
  const later = core.keybindings.registerKeybinding({
    id: "later",
    label: "Later extension",
    action: { kind: "command", commandId: other },
    keybinding: "Alt+Shift+1",
  });
  await expect(core.keyboard.resetAssignment(tab)).rejects.toThrow("Later extension");
  later.dispose();
  await expect(core.keyboard.setAssignment(tab, { keybinding: "Alt+Shift+space" })).rejects.toThrow("assigned");
  await expect(core.keyboard.setAssignment(tab, { keybinding: "Alt+Shift+space K" })).rejects.toThrow("assigned");
  await core.keyboard.resetAssignment(tab);
  expect(core.keyboard.getAssignment(tab)).toBeUndefined();
});

test("move flow changes nothing until a destination is selected and preserves presentation identity", async () => {
  const { core, ticket } = setup();
  const original = ticket("A");
  ticket("B", "secondary");
  core.keyboard.open();
  await core.keyboard.invoke("workbench.keyboard.moveTab");
  expect(core.keyboard.store.getState().selection?.choices).toHaveLength(2);
  await core.keyboard.choose("1");
  expect(core.keyboard.listTabs().find((tab) => tab.id === original.widgetId)?.region).toBe("main");
  core.keyboard.finish();
  expect(core.keyboard.listTabs().find((tab) => tab.id === original.widgetId)?.region).toBe("main");
  core.keyboard.open();
  await core.keyboard.invoke("workbench.keyboard.moveTab");
  await core.keyboard.choose("1");
  await core.keyboard.choose("1");
  expect(core.keyboard.listTabs().find((tab) => tab.id === original.widgetId)?.region).toBe("secondary");
});

test("hints match typed arguments and show the remaining layer path", async () => {
  const { core } = setup();
  core.commands.registerCommand({ id: "open", label: "Open" }, { execute() {} });
  core.keybindings.registerKeybinding({
    action: { kind: "command", commandId: "open", args: { id: "one" } },
    keybinding: "P",
    layer: "go",
    sticky: true,
  });
  core.keyboard.open();
  expect(core.keyboard.hint({ kind: "command", commandId: "open", args: { id: "two" } })).toBeUndefined();
  expect(core.keyboard.hint({ kind: "command", commandId: "open", args: { id: "one" } })).toBe("G → P");
  await core.keyboard.press("g");
  expect(core.keyboard.hint({ kind: "command", commandId: "open", args: { id: "one" } })).toBe("P");
});

test("tooltips can request a shared layered hint without activating keyboard mode", () => {
  const { core } = setup();
  core.commands.registerCommand({ id: "move", label: "Move" }, { execute() {} });
  const action = { kind: "command" as const, commandId: "move", args: { tool: "move" } };
  core.keybindings.registerKeybinding({ action, keybinding: "V", layer: "go" });
  const state = core.keyboard.store.getState();
  expect(core.keyboard.hint(action, { includeLayers: true })).toBe("Alt+Shift+Space → G → V");
  expect(core.keyboard.store.getState()).toBe(state);
  expect(core.keyboard.hint(action)).toBeUndefined();
});

test("Option preview includes the complete entry chord for layered shortcuts", () => {
  const { core } = setup();
  for (const id of ["sequence", "chord"]) core.commands.registerCommand({ id, label: id }, { execute() {} });
  core.keybindings.registerKeybinding({
    action: { kind: "command", commandId: "sequence" },
    keybinding: "P",
    layer: "go",
  });
  core.keybindings.registerKeybinding({ action: { kind: "command", commandId: "chord" }, keybinding: "Alt+Shift+J" });
  core.keyboard.setPreview(true);
  expect(core.keyboard.hint({ kind: "command", commandId: "chord" })).toBe("Alt+Shift+J");
  expect(core.keyboard.hint({ kind: "command", commandId: "sequence" })).toBe("Alt+Shift+Space → G → P");
  expect(core.keyboard.store.getState().active).toBe(false);
  core.keyboard.open();
  expect(core.keyboard.hint({ kind: "command", commandId: "sequence" })).toBe("G → P");
});

test("deprecated Help layer bindings join Current view", async () => {
  const { core } = setup();
  let calls = 0;
  core.commands.registerCommand(
    { id: "docs", label: "Docs" },
    {
      execute: () => {
        calls++;
      },
    },
  );
  core.keybindings.registerKeybinding({
    action: { kind: "command", commandId: "docs" },
    keybinding: "D",
    layer: "help",
  });
  core.keyboard.open();
  await core.keyboard.press("a");
  await core.keyboard.press("d");
  expect(calls).toBe(1);
});

test("current action resolves hidden resource parameters from the chosen target", async () => {
  const { core, ticket } = setup();
  ticket("A");
  ticket("B", "secondary");
  let changed: unknown;
  core.commands.registerCommand(
    { id: "rename", label: "Rename", params: { ticketId: { type: "string", resolvedFrom: "resource" } } },
    {
      execute: (args) => {
        changed = args;
      },
    },
  );
  core.keybindings.registerKeybinding({
    action: { kind: "command", commandId: "rename" },
    layer: "current",
    keybinding: "R",
    targetScope: "resource",
  });
  core.keyboard.open();
  await core.keyboard.press("a");
  await core.keyboard.press("r");
  await core.keyboard.choose("2");
  expect(changed).toEqual({ ticketId: "B" });
});

test("target availability receives the same resolved resource arguments as execution", async () => {
  const { core, ticket } = setup();
  ticket("A");
  ticket("B", "secondary");
  let changed: unknown;
  core.commands.registerCommand(
    { id: "scoped-rename", label: "Rename", params: { ticketId: { type: "string", resolvedFrom: "resource" } } },
    {
      isEnabled: (args: { ticketId?: string } | undefined) => args?.ticketId === "B",
      execute: (args) => {
        changed = args;
      },
    },
  );
  core.keybindings.registerKeybinding({
    action: { kind: "command", commandId: "scoped-rename" },
    layer: "current",
    keybinding: "R",
    targetScope: "resource",
  });
  core.keyboard.open();
  await core.keyboard.press("a");
  await core.keyboard.press("r");
  expect(changed).toEqual({ ticketId: "B" });
});

test("matching action contributions combine their visible targets before resolving ambiguity", async () => {
  const { core, ticket } = setup();
  ticket("A");
  ticket("B", "secondary");
  let calls = 0;
  core.commands.registerCommand(
    { id: "same", label: "Same action" },
    {
      execute: () => {
        calls++;
      },
    },
  );
  for (const id of ["A", "B"])
    core.keybindings.registerKeybinding({
      id,
      action: { kind: "command", commandId: "same" },
      keybinding: "S",
      layer: "current",
      targetScope: "resource",
      when: `workbench.resource.id == '${id}'`,
    });
  core.keyboard.open();
  await core.keyboard.press("a");
  await core.keyboard.press("s");
  expect(calls).toBe(0);
  expect(core.keyboard.store.getState().selection?.choices).toHaveLength(2);
});

test("disabling a tab navigation shortcut stops its execution in keyboard mode", async () => {
  const { core, ticket } = setup();
  ticket("A");
  ticket("B");
  core.keyboard.open();
  const before = core.keyboard.store.getState().selectedId;
  await core.keyboard.setAssignment("workbench.keyboard.ArrowRight", { disabled: true });
  await core.keyboard.invoke("workbench.keyboard.ArrowRight");
  expect(core.keyboard.store.getState().selectedId).toBe(before);
});

test("panel focus can select a single view that has no numbered tab", () => {
  const { core } = setup();
  core.layout.registerWidget({
    id: "single",
    title: "Single view",
    region: "main",
    rendererId: "test",
    closable: false,
  });
  const single = core.layout.openWidget("single", { role: "location" });
  expect(core.keyboard.listTabs()).toHaveLength(0);
  core.keyboard.open();
  core.keyboard.selectPresentation(single.widgetId);
  expect(core.keyboard.store.getState().selectedId).toBe(single.widgetId);
  expect(core.keyboard.store.getState().active).toBe(true);
});

test("Current view follows rendered visibility when a menu collapses responsively", () => {
  const { core, ticket } = setup();
  const a = ticket("A");
  const b = ticket("B", "secondary");
  let visible = true;
  core.keyboard.registerVisibleRegion("main", () => [a.widgetId]);
  const registration = core.keyboard.registerVisibleRegion("secondary", () => (visible ? [b.widgetId] : []));
  expect(core.keyboard.visibleTargets().map((target) => target.id)).toContain(b.widgetId);
  visible = false;
  expect(core.keyboard.visibleTargets().map((target) => target.id)).toEqual([a.widgetId]);
  registration.dispose();
});

test("completed panel focus exits mode and unfinished selectors retain their group", async () => {
  const { core, ticket } = setup();
  ticket("A");
  ticket("B", "secondary");
  core.keyboard.open();
  await core.keyboard.press("g");
  await core.keyboard.invoke("workbench.keyboard.focus");
  await core.keyboard.choose("2");
  expect(core.keyboard.store.getState().active).toBe(false);
  expect(core.keyboard.store.getState().selectedRegion).toBe("secondary");
  core.keyboard.open();
  await core.keyboard.press("g");
  await core.keyboard.invoke("workbench.keyboard.moveTab");
  core.keyboard.back();
  expect(core.keyboard.store.getState().path).toEqual(["G"]);
});

test("the direct focus chooser hands focus to the selected panel without leaving shortcut mode open", async () => {
  const { core, ticket } = setup();
  const main = ticket("A");
  ticket("B", "secondary");
  await core.commands.executeCommand("workbench.keyboard.focus");
  await core.keyboard.choose("1");
  expect(core.layout.getLayout().activeWidgetId).toBe(main.widgetId);
  expect(core.focus.getActiveRegion()).toBe("main");
  expect(core.keyboard.store.getState().active).toBe(false);
});

test("layer assignments reject strict prefixes while keeping exact-key conflicts available", async () => {
  const { core } = setup();
  for (const id of ["short", "long"]) core.commands.registerCommand({ id, label: id }, { execute() {} });
  core.keybindings.registerKeybinding({
    id: "short",
    sourceExtensionId: "one",
    action: { kind: "command", commandId: "short" },
    layer: "settings",
    keybinding: "Q",
  });
  core.keybindings.registerKeybinding({
    id: "long",
    sourceExtensionId: "two",
    action: { kind: "command", commandId: "long" },
    layer: "settings",
    keybinding: "Z",
  });
  await expect(core.keyboard.setAssignment("long", { keybinding: "Q S" })).rejects.toThrow("prefix");
  await core.keyboard.setAssignment("long", { keybinding: "Q" });
  expect(core.keyboard.getAssignment("long")?.keybinding).toBe("Q");
});

test("contributed terminal and longer paths require an explicit action choice", async () => {
  const { core } = setup();
  const calls: string[] = [];
  for (const [id, keybinding] of [
    ["short", "Q"],
    ["long", "Q S"],
  ]) {
    core.commands.registerCommand(
      { id: id!, label: id! },
      {
        execute() {
          calls.push(id!);
        },
      },
    );
    core.keybindings.registerKeybinding({
      action: { kind: "command", commandId: id! },
      layer: "settings",
      keybinding: keybinding!,
    });
  }
  core.keyboard.open();
  await core.keyboard.press("s");
  await core.keyboard.press("q");
  expect(calls).toEqual([]);
  expect(core.keyboard.store.getState().selection?.title).toBe("Choose action");
  await core.keyboard.choose("2");
  expect(calls).toEqual(["long"]);
});

test("directional panel focus completes in Secondary's selected presentation", async () => {
  const { core, ticket } = setup();
  const main = ticket("A");
  ticket("B", "secondary");
  const secondary = ticket("C", "secondary");
  core.keyboard.open();
  core.keyboard.selectPresentation(main.widgetId);
  const down = core.keyboard.catalog().find((entry) => entry.label === "Focus panel down")!;
  await core.keyboard.invoke(down.id);
  expect(core.keyboard.store.getState().selectedId).toBe(secondary.widgetId);
  expect(core.keyboard.store.getState().active).toBe(false);
  expect(core.commands.isCommandEnabled("workbench.keyboard.focus.down")).toBe(false);
});

test("direct panel navigation follows live focus after leaving shortcut mode", async () => {
  const { core, ticket } = setup();
  const main = ticket("A");
  ticket("B", "secondary");
  core.keyboard.open();
  core.keyboard.selectPresentation(main.widgetId);
  core.keyboard.finish();
  core.focus.setActiveRegion("secondary");
  await core.commands.executeCommand("workbench.keyboard.focus.up");
  expect(core.layout.getLayout().activeWidgetId).toBe(main.widgetId);
  expect(core.focus.getActiveRegion()).toBe("main");
  expect(core.keyboard.store.getState().active).toBe(false);
});

test("direct tab cycling starts from the active tab after leaving shortcut mode", () => {
  const { core, ticket } = setup();
  const first = ticket("A");
  const second = ticket("B");
  const third = ticket("C");
  core.keyboard.open();
  core.keyboard.selectPresentation(first.widgetId);
  core.keyboard.finish();
  core.layout.activateWidget(second.widgetId);
  core.keyboard.nextTab(1);
  expect(core.layout.getLayout().activeWidgetId).toBe(third.widgetId);
  expect(core.keyboard.store.getState().active).toBe(false);
});

test("panel directions refresh when discovery selects the active Secondary tab", async () => {
  const { core, ticket } = setup();
  ticket("A");
  ticket("B", "secondary");
  core.keyboard.catalog();
  core.keyboard.open();
  const directions = core.keyboard.catalog().filter((entry) => entry.label.startsWith("Focus panel "));
  expect(directions.find((entry) => entry.label === "Focus panel up")?.disabled).toBe(false);
  expect(directions.find((entry) => entry.label === "Focus panel down")?.disabled).toBe(true);
});

test("pin selector toggles retention without reordering the tab", async () => {
  const { core, ticket } = setup();
  const tab = ticket("A");
  core.keyboard.open();
  await core.keyboard.invoke("workbench.keyboard.pinTab");
  await core.keyboard.choose("1");
  expect(core.keyboard.listTabs()[0]?.id).toBe(tab.widgetId);
  expect(core.keyboard.listTabs()[0]?.tabRetention).toBe("preview");
  expect(core.keyboard.store.getState().active).toBe(false);
});

test("a completed focus request is consumed before switching workbenches", async () => {
  const { core, ticket } = setup();
  ticket("first");
  core.keyboard.open();
  core.keyboard.finish();
  expect(core.keyboard.store.getState().restoreFocus).toBe(true);
  core.keyboard.completeFocusRestore();
  core.activation.setActive(false);
  core.activation.setActive(true);
  expect(core.keyboard.store.getState().restoreFocus).toBe(false);
  await core.dispose();
});
