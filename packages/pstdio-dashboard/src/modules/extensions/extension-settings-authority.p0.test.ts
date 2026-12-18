import { expect, test } from "bun:test";
import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { createScopedQueryClient } from "@pstdio/sdk/extensions";
import { dashboardHomePage } from "@/home-page.fixture";
import { selectDashboardProject } from "@/shared/app/project-context";
import { resolveDashboardPersistenceScope } from "@/shared/workbench/dashboard-persistence-scope";
import { createWorkbench, type WorkbenchLayout } from "@/workbench/public/index";
import { createWorkbenchSettingsModule, WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "@/workbench/public/react";
import { createExtensionSettingsRetirement } from "./extension-settings-authority";
import { createExtensionsModule } from "./module";
import { emptyAppearance, flushMicrotasks, metadata } from "./module-test-fixtures";

const panelId = "pstdio.extension-lab.settings-panel.account";
const viewId = metadata.views[0]!.id;
const accountMetadata = (title: string, withPage = false): WorkbenchExtensionMetadata => ({
  ...metadata,
  pages: withPage ? metadata.pages : [],
  navigationItems: [],
  views: [{ ...metadata.views[0]!, title }],
  settingsPanels: [
    {
      id: panelId,
      extensionId: "pstdio.extension-lab",
      view: { extensionId: "pstdio.extension-lab", kind: "view", id: "labPage" },
      slot: { id: "global.settingsPanels" },
    },
  ],
});

const fixture = async (withPage = false) => {
  const queries = createScopedQueryClient({ runtimeId: crypto.randomUUID(), accountId: "old", extensionId: "pstdio" });
  const fresh = Promise.withResolvers<WorkbenchExtensionMetadata>();
  let reads = 0;
  const layouts = new Map<string | undefined, WorkbenchLayout>();
  const workbench = createWorkbench({
    defaultPage: dashboardHomePage,
    resolvePagePersistenceScope: resolveDashboardPersistenceScope,
    layoutPersistence: {
      getLayout: (scope) => layouts.get(scope),
      setLayout: (layout, scope) => {
        layouts.set(scope, structuredClone(layout));
      },
    },
  });
  workbench.views.registerView({ id: "home", title: "Home", body: { kind: "react", render: () => null } });
  workbench.pages.registerPage({
    id: "home",
    ref: dashboardHomePage,
    path: "home",
    modeId: "project",
    main: { kind: "view", view: { kind: "view", id: "home" }, cardinality: "one" },
    slots: [],
  });
  workbench.modes.registerMode({ id: "project", label: "Project", activate: () => {} });
  workbench.registerModule(createWorkbenchSettingsModule());
  selectDashboardProject(workbench, { id: "settings-account", name: "Account settings" });
  const registration = workbench.registerModule(
    createExtensionsModule({
      queries,
      loadAppearance: async () => emptyAppearance,
      loadMetadata: () =>
        ++reads === 1 ? Promise.resolve(accountMetadata("Old private account", withPage)) : fresh.promise,
    }),
  );
  await flushMicrotasks();
  if (withPage) {
    workbench.pageLocations.setProject("settings-account");
    expect(
      workbench.pageLocations.navigate({
        kind: "page",
        page: { extensionId: "pstdio.extension-lab", kind: "page", id: "labPage" },
      }).ok,
    ).toBe(true);
  }
  await workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID, { panelId });
  const shell = () => workbench.layout.getLayout().regions.overlay.widgets[0];
  expect(shell()?.resource?.metadata?.panelId).toBe(panelId);
  const retire = async () => {
    queries.setAuthority({ accountId: "local" });
    await flushMicrotasks();
    expect(workbench.views.getView(viewId)).toBeUndefined();
    expect(workbench.settings.getPanel(panelId)).toBeUndefined();
  };
  return {
    workbench,
    queries,
    shell,
    fresh,
    retire,
    async close() {
      fresh.resolve(accountMetadata("Fresh signed-out account", withPage));
      registration.dispose();
      queries.dispose();
      await workbench.dispose();
    },
  };
};

test("account retirement purges old settings data and preserves only the selected global panel intent", async () => {
  const f = await fixture();
  try {
    await f.retire();
    expect(f.shell()?.resource).toEqual({ type: "workbench-settings", id: panelId, metadata: { panelId } });
    expect(f.shell()?.title).not.toContain("Old private account");
    f.fresh.resolve(accountMetadata("Fresh signed-out account"));
    await flushMicrotasks();
    expect(f.shell()?.resource?.metadata?.panelId).toBe(panelId);
    expect(f.shell()?.resource?.label).toBe("Fresh signed-out account");
    expect(f.workbench.views.getView(viewId)?.title).toBe("Fresh signed-out account");
  } finally {
    await f.close();
  }
});

test("closing settings during a held account catalog is authoritative", async () => {
  const f = await fixture();
  try {
    await f.retire();
    f.workbench.overlays.closeOverlay(f.shell()!.widgetId);
    f.fresh.resolve(accountMetadata("Fresh signed-out account"));
    await flushMicrotasks();
    expect(f.shell()).toBeUndefined();
  } finally {
    await f.close();
  }
});

test("choosing another settings panel during account replacement keeps the newer destination", async () => {
  const f = await fixture();
  try {
    f.workbench.settings.registerPanel({
      id: "runtime",
      title: "Runtime",
      scope: "global",
      kind: "schema",
      preferences: [],
    });
    await f.retire();
    await f.workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID, { panelId: "runtime" });
    f.fresh.resolve(accountMetadata("Fresh signed-out account"));
    await flushMicrotasks();
    expect(f.shell()?.resource?.metadata?.panelId).toBe("runtime");
  } finally {
    await f.close();
  }
});

for (const change of ["removed", "project-only"] as const) {
  test(`a fresh catalog with the global panel ${change} cannot restore its old destination`, async () => {
    const f = await fixture();
    try {
      await f.retire();
      const next = accountMetadata("Fresh signed-out account");
      next.settingsPanels =
        change === "removed"
          ? []
          : next.settingsPanels!.map((panel) => ({ ...panel, slot: { id: "project.settingsPanels" } }));
      f.fresh.resolve(next);
      await flushMicrotasks();
      expect(f.shell()).toBeUndefined();
    } finally {
      await f.close();
    }
  });
}

test("changing projects retires a held settings intent before its former catalog settles", async () => {
  const f = await fixture();
  try {
    await f.retire();
    selectDashboardProject(f.workbench, { id: "another-project", name: "Another project" });
    f.fresh.resolve(accountMetadata("Fresh signed-out account"));
    await flushMicrotasks();
    expect(f.shell()).toBeUndefined();
  } finally {
    await f.close();
  }
});

test("logout can retire account and removed-project owners before the fresh global settings catalog settles", async () => {
  const f = await fixture();
  try {
    await f.retire();
    f.queries.clearScope({ projectId: "settings-account" });
    await flushMicrotasks();
    expect(f.shell()?.resource).toEqual({ type: "workbench-settings", id: panelId, metadata: { panelId } });
    f.fresh.resolve(accountMetadata("Fresh signed-out account"));
    await flushMicrotasks();
    expect(f.shell()?.resource?.label).toBe("Fresh signed-out account");
  } finally {
    await f.close();
  }
});

for (const action of ["close", "navigate", "dispose"] as const) {
  test(`a synchronous ${action} during settings retirement cannot be overwritten by the old intent`, async () => {
    const f = await fixture();
    const pending = createExtensionSettingsRetirement(f.workbench);
    try {
      f.workbench.settings.registerPanel({
        id: "runtime",
        title: "Runtime",
        scope: "global",
        kind: "schema",
        preferences: [],
      });
      pending.retire(() => {
        if (action === "dispose") pending.dispose();
        else if (action === "close") f.workbench.overlays.closeOverlay(f.shell()!.widgetId);
        else
          f.workbench.overlays.openOverlay("workbench.settings", {
            resource: { type: "workbench-settings", id: "runtime", metadata: { panelId: "runtime" } },
          });
      });
      pending.complete();
      if (action === "navigate") expect(f.shell()?.resource?.metadata?.panelId).toBe("runtime");
      else expect(f.shell()).toBeUndefined();
    } finally {
      pending.dispose();
      await f.close();
    }
  });
}

// Critical: retiring an extension page temporarily selects another mode and rotates layout storage.
test("global settings survives a temporary mode layout rotation while its catalog retires", async () => {
  const f = await fixture();
  const pending = createExtensionSettingsRetirement(f.workbench);
  try {
    pending.retire(() => f.workbench.layout.setPersistenceScope("fallback-mode"));
    expect(f.shell()?.resource).toEqual({ type: "workbench-settings", id: panelId, metadata: { panelId } });
    pending.complete();
    expect(f.shell()?.resource?.metadata?.panelId).toBe(panelId);
  } finally {
    pending.dispose();
    await f.close();
  }
});

for (const action of ["close", "navigate"] as const) {
  test(`a ${action} before a retirement mode rotation takes precedence over the former settings intent`, async () => {
    const f = await fixture();
    const pending = createExtensionSettingsRetirement(f.workbench);
    try {
      pending.retire(() => {
        if (action === "close") f.workbench.overlays.closeOverlay(f.shell()!.widgetId);
        else
          f.workbench.overlays.openOverlay("workbench.settings", {
            resource: { type: "workbench-settings", id: "runtime", metadata: { panelId: "runtime" } },
          });
        f.workbench.layout.setPersistenceScope("fallback-mode");
      });
      pending.complete();
      if (action === "close") expect(f.shell()).toBeUndefined();
      else expect(f.shell()?.resource?.metadata?.panelId).toBe("runtime");
    } finally {
      pending.dispose();
      await f.close();
    }
  });
}

// Critical: an active extension page falls back through more than one layout scope.
test("global settings survives retirement of the active extension page and its replacement catalog", async () => {
  const f = await fixture(true);
  try {
    await f.retire();
    expect(f.shell()?.resource).toEqual({ type: "workbench-settings", id: panelId, metadata: { panelId } });
    f.fresh.resolve(accountMetadata("Fresh signed-out account", true));
    await flushMicrotasks();
    await flushMicrotasks();
    expect(f.workbench.pages.store.getState().location).toEqual({ page: dashboardHomePage });
    expect(f.shell()?.resource?.metadata?.panelId).toBe(panelId);
    expect(f.shell()?.resource?.label).toBe("Fresh signed-out account");
  } finally {
    await f.close();
  }
});

test("global settings survives a layout rotation after its retirement callback returns", async () => {
  const f = await fixture();
  const pending = createExtensionSettingsRetirement(f.workbench);
  try {
    pending.retire(() => {});
    f.workbench.layout.setPersistenceScope("later-fallback-mode");
    expect(f.shell()?.resource).toEqual({ type: "workbench-settings", id: panelId, metadata: { panelId } });
  } finally {
    pending.dispose();
    await f.close();
  }
});

// Critical: a fallback scope can already contain Settings from an earlier visit.
for (const action of ["retain", "navigate", "close"] as const) {
  test(`restoring older Settings respects the current opening (${action})`, async () => {
    const layouts = new Map<string | undefined, WorkbenchLayout>();
    const workbench = createWorkbench({
      layoutPersistence: {
        getLayout: (scope) => layouts.get(scope),
        setLayout: (layout, scope) => {
          layouts.set(scope, structuredClone(layout));
        },
      },
    });
    workbench.registerModule(createWorkbenchSettingsModule());
    for (const id of ["teams", "runtime", "appearance"])
      workbench.settings.registerPanel({ id, title: id, scope: "global", kind: "schema", preferences: [] });
    let pending: ReturnType<typeof createExtensionSettingsRetirement> | undefined;
    let interruption: { dispose(): void } | undefined;
    const shell = () => workbench.layout.getLayout().regions.overlay.widgets[0];
    try {
      workbench.layout.setPersistenceScope("fallback");
      await workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID, { panelId: "runtime" });
      workbench.layout.setPersistenceScope("active");
      await workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID, { panelId: "teams" });
      // A newer user action during the transition must win over the carried opening.
      interruption = workbench.layout.onDidChangePersistenceScope(() => {
        if (action === "close") workbench.overlays.closeOverlay(shell()!.widgetId);
        if (action === "navigate")
          workbench.overlays.openOverlay("workbench.settings", {
            resource: { type: "workbench-settings", id: "appearance", metadata: { panelId: "appearance" } },
          });
      });
      pending = createExtensionSettingsRetirement(workbench);
      pending.retire(() => workbench.layout.setPersistenceScope("fallback"));
      const expected = { retain: "teams", navigate: "appearance", close: undefined }[action];
      expect(shell()?.resource?.metadata?.panelId).toBe(expected);
      pending.complete();
      expect(shell()?.resource?.metadata?.panelId).toBe(expected);
    } finally {
      interruption?.dispose();
      pending?.dispose();
      await workbench.dispose();
    }
  });
}
