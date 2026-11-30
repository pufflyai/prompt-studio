import { expect, test } from "bun:test";
import { createWorkbench, type WorkbenchCompositionAddablePanel } from "../../core";
import { listOpenResourceChoices } from "./empty-panel-open-resources";

const panel = (title: string, resourceKinds: string[]) =>
  ({
    panelId: title,
    region: "side",
    contribution: { id: title, title, resourceKinds },
  }) as unknown as WorkbenchCompositionAddablePanel;

test("empty panels offer Open <kind> for searchable kinds unless a panel card already offers it", () => {
  const workbench = createWorkbench();
  for (const kind of ["session", "terminal"]) {
    workbench.resources.registerKind({ kind, label: kind[0]!.toUpperCase() + kind.slice(1) });
    workbench.commandPaletteResources.registerProvider({
      id: kind,
      title: kind,
      resourceKind: kind,
      query: async () => [],
    });
  }
  const choices = listOpenResourceChoices(workbench, "side", [
    panel("New session", ["session"]),
    panel("Open terminal", ["terminal"]),
  ]);
  expect(choices.map((choice) => choice.label)).toEqual(["Open session"]);
});
