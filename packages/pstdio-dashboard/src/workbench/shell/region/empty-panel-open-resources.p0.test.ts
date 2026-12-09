import { expect, test } from "bun:test";
import { createWorkbench, type WorkbenchCompositionAddablePanel } from "../../model";
import { harness, navigate } from "../../model/controllers/composition/placement-lifecycle-test-support";
import { listOpenResourceChoices } from "./empty-panel-open-resources";

const panel = (title: string, resourceKinds: string[]) =>
  ({
    panelId: title,
    region: "side",
    contribution: { id: title, title, resourceKinds },
    openResource: async () => {},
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
  const choices = listOpenResourceChoices(workbench, [
    panel("New session", ["session"]),
    panel("Open terminal", ["terminal"]),
  ]);
  expect(choices.map((choice) => choice.label)).toEqual(["Open session"]);
});

test("opening a search result uses its placement and later navigation reuses the tab", async () => {
  const workbench = harness();
  const panel = { kind: "placement", extensionId: "test", id: "session" } as const;
  const resource = { type: "session", id: "session-1" };
  let created = 0;
  workbench.resources.registerKind({ kind: "session", label: "Session" });
  workbench.commands.registerCommand(
    { id: "new-session", label: "New session" },
    {
      execute: () => {
        created++;
      },
    },
  );
  workbench.modePlacements.registerPlacement({
    id: "session",
    ref: panel,
    modeId: "edit",
    region: "side",
    item: {
      kind: "binding",
      binding: {
        view: { kind: "view", id: "editor" },
        kinds: [{ kind: "resource-kind", id: "session" }],
        cardinality: "many",
        add: { kind: "command", target: { command: { kind: "command", id: "new-session" } } },
      },
    },
  });
  workbench.commandPaletteResources.registerProvider({
    id: "sessions",
    title: "Sessions",
    resourceKind: "session",
    query: async () => [{ id: resource.id, label: "Existing session", resource, activate() {} }],
  });
  await workbench.navigation.openTarget(navigate("alpha"));

  const choices = listOpenResourceChoices(workbench, workbench.composition.panelsFor("side").addable);
  expect(choices.map((choice) => choice.label)).toEqual(["Open session"]);
  choices[0]!.open();

  const search = workbench.commandPalette.store.getState().resourceSearch!;
  const loaded = Promise.withResolvers<void>();
  const unsubscribe = search.subscribe!(() => loaded.resolve());
  search.list("");
  await loaded.promise;
  unsubscribe();
  const [result] = search.list("");
  await result!.activate!(result!.resource);

  const [opened] = workbench.layout.getLayout().regions.side.widgets;
  expect(opened?.placementIdentity).toMatchObject({ kind: "mode", placementId: "session" });
  expect(opened?.resource).toMatchObject(resource);
  expect(opened?.tabRetention).toBe("persistent");
  expect(created).toBe(0);
  await workbench.navigation.openTarget({ kind: "panel", panel, resource, region: "side", open: "preview" });
  expect(workbench.layout.getLayout().regions.side.widgets.map((tab) => tab.widgetId)).toEqual([opened!.widgetId]);
});
