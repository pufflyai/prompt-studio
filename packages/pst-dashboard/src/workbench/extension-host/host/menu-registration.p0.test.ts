import { expect, test } from "bun:test";
import { createWorkbench } from "../../model";
import { emptyWorkbenchExtensionMetadata } from "../contributions/extension-contributions";
import { registerWorkbenchExtensionContributions } from "./workbench-extension-host";

test("the menu and palette each publish their aliases in a single registration", () => {
  const workbench = createWorkbench();
  const initial = workbench.commands.listCommands().length;
  const snapshots: number[] = [];
  const stop = workbench.commands.store.subscribe((next) =>
    snapshots.push(Object.keys(next.commands).length - initial),
  );
  const extensionId = "lab";
  const commandId = "lab.command.open";
  const actions = ["first", "second", "third"].map((id) => ({ id, commandId, extensionId, label: id }));
  const registered = registerWorkbenchExtensionContributions({
    projectId: "project",
    workbench,
    executeCommand: async () => undefined,
    menuSlotsById: new Map([["note.headerPrimary", { menuPath: ["header"] }]]),
    metadata: {
      ...emptyWorkbenchExtensionMetadata,
      commands: [{ id: commandId, extensionId, title: "Open" }],
      commandPaletteContributions: actions,
      menuContributions: actions.map((action) => ({ ...action, slotId: "note.headerPrimary" })),
    },
  });
  try {
    expect(snapshots).toEqual([1, 4, 7]);
    registered.dispose();
    expect(snapshots.slice(3)).toEqual([4, 1, 0]);
  } finally {
    stop();
    workbench.dispose();
  }
});
