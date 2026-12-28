import { describe, expect, test } from "bun:test";
import { createWorkbench } from "../../workbench-core";
import type { WorkbenchLayout } from "../layout/layout-types";

const page = { kind: "page", extensionId: "test", id: "notes" } as const;
const tools = { kind: "placement", extensionId: "test", id: "tools" } as const;

const setup = () => {
  const saved = new Map<string | undefined, WorkbenchLayout>();
  /** Loads the workbench over the saved layouts, as a page reload does. */
  const load = () => {
    const workbench = createWorkbench({
      layoutPersistence: {
        getLayout: (scope) => saved.get(scope),
        setLayout: (layout, scope) => saved.set(scope, structuredClone(layout)),
      },
    });
    for (const id of ["editor", "tools"])
      workbench.views.registerView({ id, title: id, body: { kind: "react", render: () => null } });
    workbench.modes.registerMode({ id: "project", activate() {} });
    workbench.pageLocations.setProject("project-1");
    return {
      workbench,
      openPage() {
        workbench.pages.registerPage({
          id: "notes",
          ref: page,
          path: "notes",
          modeId: "project",
          main: { kind: "view", view: { kind: "view", id: "editor" }, cardinality: "one" },
          slots: [],
        });
        expect(workbench.pageLocations.navigate({ kind: "page", page }).ok).toBe(true);
      },
      addTools: () =>
        workbench.modePlacements.registerPlacement({
          id: "project.tools",
          ref: tools,
          modeId: "project",
          region: "side",
          item: { kind: "view", presence: "open", view: { kind: "view", id: "tools" } },
        }),
      sideTabs: () => workbench.layout.getLayout().regions.side.widgets.length,
      async leave() {
        await Bun.sleep(0);
        workbench.dispose();
      },
    };
  };
  return load;
};

describe("a panel that opens by default", () => {
  test.each([
    "before",
    "after",
  ])("opens when it is declared %s the page over an earlier saved layout", async (order) => {
    const load = setup();
    const withoutTools = load();
    withoutTools.openPage();
    await withoutTools.leave();

    const visit = load();
    if (order === "before") visit.addTools();
    visit.openPage();
    if (order === "after") visit.addTools();
    expect(visit.sideTabs()).toBe(1);
  });

  test("stays closed after a person closes it, also when a visit saves the layout without it", async () => {
    const load = setup();
    const first = load();
    first.addTools();
    first.openPage();
    first.workbench.modePlacements.closePlacement({
      kind: "mode",
      modeId: "project",
      placementId: "project.tools",
      instanceKey: "default",
    });
    await first.leave();

    const withoutTools = load();
    withoutTools.openPage();
    withoutTools.workbench.layout.setRegionSize("side", 420);
    await withoutTools.leave();

    const visit = load();
    visit.addTools();
    visit.openPage();
    expect(visit.sideTabs()).toBe(0);
  });
});
