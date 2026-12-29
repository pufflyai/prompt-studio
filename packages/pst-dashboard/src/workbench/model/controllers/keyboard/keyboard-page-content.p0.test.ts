import { expect, test } from "bun:test";
import { createWorkbench } from "../../workbench-core";

test("the page in Main can be selected and used by Current view shortcuts", async () => {
  const core = createWorkbench({ initialSidePanelMode: "attached" });
  const page = { kind: "page", extensionId: "preview", id: "note" } as const;
  core.modes.registerMode({ id: "notes", activate() {} });
  core.views.registerView({ id: "note", title: "Note", body: { kind: "react", render: () => null } });
  core.pages.registerPage({
    id: "note",
    ref: page,
    path: "note",
    modeId: "notes",
    resource: { kinds: [{ kind: "resource-kind", id: "note" }] },
    view: { kind: "view", id: "note" },
  });
  const calls: Array<string | undefined> = [];
  core.commands.registerCommand(
    { id: "note.export", label: "Export" },
    {
      isVisible: (_args, context) => context?.region === "main",
      execute: (_args, context) => {
        calls.push(context?.resource?.id);
      },
    },
  );
  core.keybindings.registerKeybinding({
    action: { kind: "command", commandId: "note.export" },
    keybinding: "E",
    layer: "current",
    targetScope: "resource",
  });
  core.pageLocations.setProject("project");
  await core.navigation.openTarget({ kind: "page", page, resource: { type: "note", id: "n1", label: "Note 1" } });
  core.layout.registerWidget({ id: "tool", title: "Tool", region: "side", rendererId: "test" });
  const tool = core.layout.openWidget("tool", { region: "side" });
  core.focus.setActiveRegion("main");
  const content = core.pages.getContent()!;

  core.keyboard.open();
  expect(core.keyboard.store.getState()).toMatchObject({ selectedId: content.widgetId, selectedRegion: "main" });
  await core.keyboard.press("a");
  await core.keyboard.press("e");
  expect(calls).toEqual(["n1"]);

  core.keyboard.selectPresentation(tool.widgetId);
  expect(core.keyboard.store.getState().selectedRegion).toBe("side");
  core.keyboard.selectPresentation(content.widgetId);
  expect(core.keyboard.store.getState().selectedRegion).toBe("main");
});
