import { describe, expect, mock, test } from "bun:test";
import { createHomeModule, dashboardHomePage } from "@/home-page.fixture";
import { getWriter } from "@/lib/sync/collections";
import { selectDashboardProject } from "@/shared/app/project-context";
import {
  clearDashboardExtensionsReadyProject,
  getDashboardExtensionsReadyProjectId,
  setDashboardExtensionsReadyProject,
  setDashboardExtensionsRegisteredProject,
} from "@/shared/extensions/extension-readiness";
import { clearCachedDashboardExtensionMetadata } from "@/shared/extensions/workbench-extension-contributions";
import { resolveDashboardPersistenceScope } from "@/shared/workbench/dashboard-persistence-scope";
import {
  createWorkbench,
  type PersistedWorkbenchPageLocation,
  type WorkbenchPageLocationBrowser,
} from "@/workbench/public/index";
import { createBootstrapModule } from "./bootstrap";
import { createExtensionsModule } from "./extensions/module";
import { emptyAppearance, flushMicrotasks, metadata } from "./extensions/module-test-fixtures";

const activeViewId = (workbench: ReturnType<typeof createWorkbench>) => {
  const region = workbench.layout.getLayout().regions.main;
  return region.widgets.find((placement) => placement.widgetId === region.activeWidgetId)?.viewId;
};

const browserAt = (url: string): WorkbenchPageLocationBrowser => {
  let current = { url };
  return {
    current: () => current,
    push: (entry) => {
      current = entry;
    },
    replace: (entry) => {
      current = entry;
    },
    back: () => undefined,
    forward: () => undefined,
    go: () => false,
    onPopState: () => ({ dispose: () => undefined }),
  };
};

describe("createBootstrapModule", () => {
  test("opens attached Side on the first launch after project tools are ready", async () => {
    const workbench = createWorkbench({ defaultPage: dashboardHomePage, initialSidePanelMode: "closed" });
    workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
    selectDashboardProject(workbench, { id: "project-1", name: "Prompt Studio" });
    const start = workbench.registerModule(createHomeModule());
    const bootstrap = workbench.registerModule(createBootstrapModule({ openInitialSideChat: true }));

    try {
      setDashboardExtensionsRegisteredProject(workbench, "project-1");
      await flushMicrotasks();
      expect(workbench.sidePanel.getMode()).toBe("closed");
      setDashboardExtensionsReadyProject(workbench, "project-1");
      await flushMicrotasks();
      expect(workbench.sidePanel.getMode()).toBe("attached");
      workbench.sidePanel.setMode("closed");
      clearDashboardExtensionsReadyProject(workbench);
      setDashboardExtensionsReadyProject(workbench, "project-1");
      await flushMicrotasks();
      expect(workbench.sidePanel.getMode()).toBe("closed");
    } finally {
      bootstrap.dispose();
      start.dispose();
      await workbench.dispose();
    }
  });

  test("waits for project contributions before opening the configured default page", async () => {
    const workbench = createWorkbench({ defaultPage: dashboardHomePage });
    workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
    selectDashboardProject(workbench, { id: "project-1", name: "Prompt Studio" });
    const start = workbench.registerModule(createHomeModule());
    const bootstrap = workbench.registerModule(createBootstrapModule());

    try {
      await flushMicrotasks();
      expect(workbench.pages.store.getState().activePageId).toBeUndefined();

      setDashboardExtensionsRegisteredProject(workbench, "project-1");
      await flushMicrotasks();
      expect(workbench.pages.store.getState().activePageId).toBe("pstdio.home.page.home");
    } finally {
      bootstrap.dispose();
      start.dispose();
    }
  });

  test("does not open project selection while a persisted project is still loading", () => {
    const workbench = createWorkbench({ defaultPage: dashboardHomePage });
    workbench.modes.registerMode({ id: "project-selection", label: "Projects", activate: () => undefined });

    const bootstrap = workbench.registerModule(
      createBootstrapModule({
        isInitialSyncComplete: () => false,
        projectSelectionPersistence: {
          getSelectedProjectId: () => "project-1",
          setSelectedProjectId: () => undefined,
        },
      }),
    );

    try {
      expect(workbench.modes.getActiveModeId()).toBeUndefined();
    } finally {
      bootstrap.dispose();
    }
  });

  for (const navigateAway of [false, true]) {
    test(`restores a delayed extension URL unless the user navigates first (${navigateAway})`, async () => {
      const loading = Promise.withResolvers<typeof metadata>();
      const browser = browserAt("/projects/project-1/extensions/pstdio.extension-lab/lab");
      const workbench = createWorkbench({
        defaultPage: dashboardHomePage,
        pageLocationBrowser: browser,
      });
      workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
      selectDashboardProject(workbench, { id: "project-1", name: "Prompt Studio" });
      const start = workbench.registerModule(createHomeModule());
      const extensions = workbench.registerModule(
        createExtensionsModule({
          loadAppearance: mock(async () => emptyAppearance),
          loadMetadata: () => loading.promise,
        }),
      );
      const bootstrap = workbench.registerModule(createBootstrapModule());

      try {
        await flushMicrotasks();
        expect(browser.current().url).toBe("/projects/project-1/extensions/pstdio.extension-lab/lab");
        expect(workbench.pages.store.getState().activePageId).toBeUndefined();
        expect(workbench.modes.getActiveModeId()).toBe("project");
        if (navigateAway)
          workbench.pageLocations.navigate({
            kind: "page",
            page: dashboardHomePage,
          });
        loading.resolve(metadata);
        await flushMicrotasks();
        await flushMicrotasks();
        if (navigateAway) expect(workbench.pages.store.getState().activePageId).toBe("pstdio.home.page.home");
        else expect(activeViewId(workbench)).toBe("pstdio.extension-lab.view.labPage");
      } finally {
        bootstrap.dispose();
        extensions.dispose();
        start.dispose();
        clearCachedDashboardExtensionMetadata("project-1");
      }
    });
  }
});

test("restores an accepted extension URL while a newer catalog read is pending", async () => {
  const loads: ReturnType<typeof Promise.withResolvers<typeof metadata>>[] = [];
  const browser = browserAt("/projects/project-1/extensions/pstdio.extension-lab/lab");
  const workbench = createWorkbench({ defaultPage: dashboardHomePage, pageLocationBrowser: browser });
  workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
  selectDashboardProject(workbench, { id: "project-1", name: "Prompt Studio" });
  const start = workbench.registerModule(createHomeModule());
  const extensions = workbench.registerModule(
    createExtensionsModule({
      loadAppearance: mock(async () => emptyAppearance),
      loadMetadata: () => {
        const load = Promise.withResolvers<typeof metadata>();
        loads.push(load);
        return load.promise;
      },
    }),
  );
  const writer = getWriter("extension_instances")!;
  let bootstrap: ReturnType<typeof workbench.registerModule> | undefined;
  try {
    await flushMicrotasks();
    loads[0]!.resolve(metadata);
    await flushMicrotasks();
    await flushMicrotasks();
    writer.upsert({ id: "bootstrap-warm-reload", scope_type: "project", scope_id: "project-1" });
    await flushMicrotasks();
    await flushMicrotasks();
    expect(loads).toHaveLength(2);
    expect(getDashboardExtensionsReadyProjectId(workbench)).toBeUndefined();
    bootstrap = workbench.registerModule(createBootstrapModule());
    expect(activeViewId(workbench)).toBe("pstdio.extension-lab.view.labPage");
  } finally {
    for (const load of loads) load.resolve(metadata);
    bootstrap?.dispose();
    extensions.dispose();
    start.dispose();
    writer.remove("bootstrap-warm-reload");
    clearCachedDashboardExtensionMetadata("project-1");
    await workbench.dispose();
  }
});

test.each([
  "success",
  "failure",
])("an extension URL waits for the latest catalog after a superseded initial %s", async (outcome) => {
  const loads: ReturnType<typeof Promise.withResolvers<typeof metadata>>[] = [];
  const latestStarted = Promise.withResolvers<void>();
  const browser = browserAt("/projects/project-1/extensions/pstdio.extension-lab/lab");
  const workbench = createWorkbench({ defaultPage: dashboardHomePage, pageLocationBrowser: browser });
  workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
  selectDashboardProject(workbench, { id: "project-1", name: "Prompt Studio" });
  const start = workbench.registerModule(createHomeModule());
  const extensions = workbench.registerModule(
    createExtensionsModule({
      loadAppearance: mock(async () => emptyAppearance),
      loadMetadata: () => {
        const load = Promise.withResolvers<typeof metadata>();
        loads.push(load);
        if (loads.length === 2) latestStarted.resolve();
        return load.promise;
      },
    }),
  );
  const bootstrap = workbench.registerModule(createBootstrapModule());
  const writer = getWriter("extension_instances")!;
  try {
    await flushMicrotasks();
    writer.upsert({ id: "bootstrap-initial-reload", scope_type: "project", scope_id: "project-1" });
    await flushMicrotasks();
    if (outcome === "success") loads[0]!.resolve(metadata);
    else loads[0]!.reject(new Error("Catalog unavailable"));
    await latestStarted.promise;
    expect(loads).toHaveLength(2);
    expect(getDashboardExtensionsReadyProjectId(workbench)).toBeUndefined();
    expect(workbench.pages.store.getState().activePageId).toBeUndefined();
    loads[1]!.resolve(metadata);
    await flushMicrotasks();
    await flushMicrotasks();
    expect(activeViewId(workbench)).toBe("pstdio.extension-lab.view.labPage");
  } finally {
    for (const load of loads) load.resolve(metadata);
    bootstrap.dispose();
    extensions.dispose();
    start.dispose();
    writer.remove("bootstrap-initial-reload");
    clearCachedDashboardExtensionMetadata("project-1");
    await workbench.dispose();
  }
});

for (const navigateAway of [false, true]) {
  test(`restores a saved tool page once its upgraded tool registers unless the user navigates first (${navigateAway})`, async () => {
    const labLocation = { page: { kind: "page", extensionId: "pstdio.extension-lab", id: "labPage" } } as const;
    const tools = { kind: "page", extensionId: "pstdio", id: "tools" } as const;
    const saved = new Map<string, PersistedWorkbenchPageLocation>([["project-1", { location: labLocation }]]);
    const loads: ReturnType<typeof Promise.withResolvers<typeof metadata>>[] = [];
    // Home is not registered, so the default page is unavailable as well.
    const workbench = createWorkbench({
      defaultPage: dashboardHomePage,
      pageLocationBrowser: browserAt("/projects/project-1"),
      pageLocationPersistence: { load: (id) => saved.get(id), save: (id, value) => saved.set(id, value) },
    });
    workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
    selectDashboardProject(workbench, { id: "project-1", name: "Prompt Studio" });
    workbench.pages.registerPage({
      id: "tools",
      ref: tools,
      path: "tools",
      modeId: "project",
      main: { kind: "panels" },
      slots: [],
    });
    const extensions = workbench.registerModule(
      createExtensionsModule({
        loadAppearance: mock(async () => emptyAppearance),
        loadMetadata: () => {
          const load = Promise.withResolvers<typeof metadata>();
          loads.push(load);
          return load.promise;
        },
      }),
    );
    const bootstrap = workbench.registerModule(createBootstrapModule());
    const writer = getWriter("extension_instances")!;
    try {
      await flushMicrotasks();
      // The tool is installed but disabled until upgraded, so it contributes no pages.
      loads[0]!.resolve({ ...metadata, pages: [], views: [], navigationItems: [] });
      await flushMicrotasks();
      await flushMicrotasks();
      expect(getDashboardExtensionsReadyProjectId(workbench)).toBe("project-1");
      expect(workbench.pages.store.getState().location).toBeUndefined();
      expect(saved.get("project-1")?.location).toEqual(labLocation);
      if (navigateAway) workbench.pageLocations.navigate({ kind: "page", page: tools });

      writer.upsert({ id: "bootstrap-upgrade", scope_type: "project", scope_id: "project-1" });
      await flushMicrotasks();
      await flushMicrotasks();
      expect(loads).toHaveLength(2);
      loads[1]!.resolve(metadata);
      await flushMicrotasks();
      await flushMicrotasks();
      expect(workbench.pages.getPage("pstdio.extension-lab.page.labPage")).toBeDefined();
      if (navigateAway) expect(workbench.pages.store.getState().location?.page).toEqual(tools);
      else expect(activeViewId(workbench)).toBe("pstdio.extension-lab.view.labPage");
    } finally {
      for (const load of loads) load.resolve(metadata);
      bootstrap.dispose();
      extensions.dispose();
      writer.remove("bootstrap-upgrade");
      clearCachedDashboardExtensionMetadata("project-1");
      await workbench.dispose();
    }
  });
}

test("delayed boot preserves the active project recovery overlay", () => {
  const workbench = createWorkbench({
    defaultPage: { kind: "page", extensionId: "pstdio", id: "tools" },
    resolvePagePersistenceScope: resolveDashboardPersistenceScope,
  });
  workbench.modes.registerMode({ id: "project", activate: () => undefined });
  selectDashboardProject(workbench, { id: "project-1", name: "Project" });
  workbench.pages.registerPage({
    id: "tools",
    ref: { kind: "page", extensionId: "pstdio", id: "tools" },
    path: "tools",
    modeId: "project",
    main: { kind: "panels" },
    slots: [],
  });
  workbench.views.registerView({
    id: "opening",
    title: "Opening project",
    body: { kind: "react", render: () => null },
  });
  workbench.overlays.registerOverlay({ id: "opening", viewId: "opening", closable: false });
  const bootstrap = workbench.registerModule(createBootstrapModule());
  const opening = workbench.overlays.openOverlay("opening");
  setDashboardExtensionsRegisteredProject(workbench, "project-1");
  expect(workbench.layout.getLayout().regions.overlay.widgets.some((placement) => placement.widgetId === opening)).toBe(
    true,
  );
  bootstrap.dispose();
});
