import { expect, test } from "bun:test";
import { getDashboardQueryClient } from "@/lib/query-client";
import { dashboardCommandIds } from "@/shared/app/commands";
import { dashboardSelectedProjectIdContextKey } from "@/shared/app/project-context";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import { getProjectExtensionQueries } from "@/shared/extensions/project-extension-queries";
import { createWorkbench, type WorkbenchLayout } from "@/workbench/public/index";
import { registerExtensionsDialog } from "./extensions-dialog";

const setup = () => {
  const layouts = new Map<string | undefined, WorkbenchLayout>();
  const workbench = createWorkbench({
    layoutPersistence: {
      getLayout: (scope) => layouts.get(scope),
      setLayout: (layout, scope) => layouts.set(scope, structuredClone(layout)),
    },
  });
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.registerModule({
    id: "extensions-test",
    activate(ctx) {
      registerExtensionsDialog(ctx);
      return [];
    },
  });
  workbench.pageLocations.setProject("project-1");
  workbench.context.set(dashboardSelectedProjectIdContextKey, "project-1");
  return workbench;
};

test("opens conflict resolution from an alert only in its owning project", async () => {
  const workbench = setup();
  try {
    await workbench.commands.executeCommand(dashboardCommandIds.openExtensions, {
      projectId: "project-1",
      resolveInstanceId: "conflicting-instance",
    });
    expect(workbench.layout.getLayout().regions.overlay.widgets[0]).toMatchObject({
      viewId: dashboardWidgetIds.extensions,
      resource: { id: "resolve:conflicting-instance" },
    });
    await workbench.commands.executeCommand(dashboardCommandIds.openExtensions, {
      projectId: "another-project",
      resolveInstanceId: "conflicting-instance",
    });
    const overlays = workbench.layout.getLayout().regions.overlay.widgets;
    expect(overlays).toHaveLength(1);
    expect(overlays[0]?.resource).toBeUndefined();
  } finally {
    workbench.dispose();
  }
});

test("a link opens its extension over the current page, in its own project only", async () => {
  const workbench = setup();
  try {
    const location = workbench.pages.store.getState().location;
    const open = (projectId: string) =>
      workbench.commands.executeCommand(dashboardCommandIds.openExtensions, { projectId, extensionId: "acme.notes" });
    const overlays = () => workbench.layout.getLayout().regions.overlay.widgets;
    await open("project-1");
    expect(overlays()[0]?.resource).toMatchObject({ id: "extension:acme.notes" });
    expect(workbench.pages.store.getState().location).toEqual(location);
    await open("another-project");
    expect(overlays()[0]?.resource).toBeUndefined();
  } finally {
    workbench.dispose();
  }
});

test("keeps Extensions reachable in the pinned navigation footer", async () => {
  const workbench = setup();
  try {
    const sections = await workbench.navigationTrees.getSections(
      { kind: "mode", id: "project", extensionId: "pstdio" },
      "footer",
    );
    expect(sections.flatMap((section) => section.nodes)).toContainEqual(
      expect.objectContaining({
        label: "Extensions",
        target: { kind: "command", commandId: dashboardCommandIds.openExtensions },
      }),
    );
  } finally {
    workbench.dispose();
  }
});

test("both Extensions shortcuts open the same modal without navigating", async () => {
  const workbench = setup();
  try {
    const location = workbench.pages.store.getState().location;
    const shortcuts = workbench.keyboard
      .catalog()
      .filter(
        ({ binding }) =>
          binding.action.kind === "command" && binding.action.commandId === dashboardCommandIds.openExtensions,
      );
    expect(shortcuts.map(({ binding }) => binding.keybinding).sort()).toEqual(["Alt+Shift+O", "E"]);
    for (const { binding } of shortcuts) await workbench.navigation.openTarget(binding.action);
    const overlays = workbench.layout.getLayout().regions.overlay.widgets;
    expect(overlays).toHaveLength(1);
    expect(overlays[0]).toMatchObject({ viewId: dashboardWidgetIds.extensions, closable: true });
    expect(workbench.pages.store.getState().location).toEqual(location);
  } finally {
    workbench.dispose();
  }
});

test("extension labels refresh only when extension data changes, not when another query starts during render", () => {
  const workbench = setup();
  const client = getDashboardQueryClient();
  const kind = workbench.resources.listKinds().find((entry) => entry.kind === "extension");
  let notified = 0;
  const stop = kind?.subscribe?.(() => notified++);
  try {
    expect(stop).toBeDefined();
    client.getQueryCache().build(client, { queryKey: ["unrelated-session-query"] });
    expect(notified).toBe(0);
    const query = getProjectExtensionQueries("project-1").extensions;
    query.accept({ extensions: [], marketplace: [] });
    expect(notified).toBe(1);
    query.dispose();
    expect(notified).toBe(2);
  } finally {
    if (typeof stop === "function") stop();
    else stop?.dispose();
    client.clear();
    workbench.dispose();
  }
});

test("keeps a live dialog across page changes and ignores saved placements after close", async () => {
  const workbench = setup();
  try {
    const { layout } = workbench;
    layout.setPersistenceScope("project/project-1");
    await workbench.commands.executeCommand(dashboardCommandIds.openExtensions);
    const dialog = layout.getLayout().regions.overlay.widgets[0]!;
    layout.setPersistenceScope("project/project-1/mode/project/page/home");
    expect(layout.getLayout().regions.overlay.widgets).toEqual([dialog]);
    layout.closePanel(dialog.widgetId);
    layout.setPersistenceScope("project/project-1");
    expect(layout.getLayout().regions.overlay.widgets).toEqual([]);
    await workbench.commands.executeCommand(dashboardCommandIds.openExtensions);
    layout.setPersistenceScope("project/project-2");
    expect(layout.getLayout().regions.overlay.widgets).toEqual([]);
  } finally {
    workbench.dispose();
  }
});

test("returning to a saved page does not reopen a dialog launched from Extensions", async () => {
  const workbench = setup();
  try {
    const { layout, overlays } = workbench;
    const shortcuts = dashboardWidgetIds.shortcutHelp;
    for (const id of ["unrelated", shortcuts]) {
      workbench.views.registerView({ id, title: id, body: { kind: "react", render: () => null } });
      overlays.registerOverlay({ id, viewId: id });
    }
    layout.setPersistenceScope("project/project-1");
    const parent = overlays.openOverlay("unrelated");
    await workbench.commands.executeCommand(dashboardCommandIds.openExtensions);
    const dialog = layout.getLayout().regions.overlay.activeWidgetId!;
    const child = overlays.openOverlay(shortcuts);
    layout.setPersistenceScope("project/project-1/mode/project/page/home");
    expect(layout.getLayout().regions.overlay.activeWidgetId).toBe(child);
    layout.closePanel(child);
    layout.closePanel(dialog);
    layout.setPersistenceScope("project/project-1");
    expect(layout.getLayout().regions.overlay.widgets.map((widget) => widget.widgetId)).toEqual([parent]);
  } finally {
    workbench.dispose();
  }
});
