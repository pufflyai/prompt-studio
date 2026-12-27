import { afterEach, describe, expect, test } from "bun:test";
import { resourceKey } from "@pstdio/sdk/extensions";
import { getCollection, getWriter, markInitialCollectionsSyncComplete } from "@/lib/sync/collections";
import { dashboardCommandIds } from "@/shared/app/commands";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import { createDashboardProjectSelectionPersistence } from "@/shared/app/project-selection-persistence";
import {
  getDashboardExtensionsReadyProjectId,
  subscribeDashboardExtensionsReadyProject,
} from "@/shared/extensions/extension-readiness";
import { openSessionsPage } from "@/shared/workbench/page-navigation";
import type { WorkbenchPageLocationBrowser } from "@/workbench/public/index";
import type { WorkbenchStorageLike } from "@/workbench/public/storage";
import { openWorkspaceFixture, registerWorkspaceProviderViews } from "@/workspaces-provider.test-support";
import { registerHomePage } from "./home-page.test-support";
import { flushMicrotasks } from "./modules/extensions/module-test-fixtures";
import { registerSessionProvider } from "./modules/sessions/session-provider.fixture";
import { createDashboardWorkbench as createWorkbench, dashboardWorkbenchStorageNamespace } from "./workbench";

const workbenches = new Set<ReturnType<typeof createWorkbench>>();
const disposeWorkbench = async (workbench: ReturnType<typeof createWorkbench>) => {
  workbenches.delete(workbench);
  await workbench.dispose();
};

const createDashboardWorkbench = (input: Parameters<typeof createWorkbench>[0] = {}) => {
  const workbench = createWorkbench(input);
  workbenches.add(workbench);
  registerWorkspaceProviderViews(workbench);
  registerHomePage(workbench);
  registerSessionProvider(workbench, {
    sessions: {
      get: async (id) => {
        const row = getCollection("sessions").get(id);
        return row ? ({ id, title: row.title, status: row.status, archived: row.archived } as never) : null;
      },
    },
  });
  return workbench;
};
const createStorage = (): WorkbenchStorageLike => {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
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
const sessionResource = {
  extensionId: "pstdio",
  projectId: "project-1",
  type: "session",
  id: "session-1",
  label: "Session one",
};
const seedSyncedRows = () => {
  getWriter("projects")?.truncateAndWrite([
    { id: "project-1", name: "Project one", created_at: "2026-01-01T00:00:00.000Z" },
    { id: "project-2", name: "Project two", created_at: "2026-01-01T00:00:00.000Z" },
  ]);
  getWriter("sessions")?.truncateAndWrite([
    {
      id: "session-1",
      project_id: "project-1",
      title: "Session one",
      status: "completed",
      agent: null,
      last_selected_model: null,
      archived: false,
      last_request_started: "2026-05-22T09:40:00Z",
      last_request_ended: "2026-05-22T09:45:00Z",
      created_at: "2026-05-22T08:20:00Z",
      updated_at: "2026-05-22T08:20:00Z",
      deleted_at: null,
    },
  ]);
  getWriter("workspaces")?.truncateAndWrite([]);
  getWriter("workspace_sessions")?.truncateAndWrite([]);
  markInitialCollectionsSyncComplete();
};
const sidePanelSessionUris = (workbench: ReturnType<typeof createDashboardWorkbench>) =>
  workbench.layout
    .listPanelInstances("side")
    .filter((panel) => panel.resource?.type === "session")
    .map((panel) => resourceKey(panel.resource));
const selectProject = async (workbench: ReturnType<typeof createDashboardWorkbench>, projectId = "project-1") => {
  const ready = Promise.withResolvers<void>();
  const onReady = () => {
    if (getDashboardExtensionsReadyProjectId(workbench) === projectId) ready.resolve();
  };
  const unsubscribe = subscribeDashboardExtensionsReadyProject(workbench, onReady);
  try {
    await workbench.commands.executeCommand(dashboardCommandIds.selectProject, {
      project: { id: projectId, name: projectId },
    });
    onReady();
    await ready.promise;
  } finally {
    unsubscribe();
  }
};
afterEach(async () => {
  // Shut down session retention and other listeners before clearing shared rows.
  const disposals = await Promise.allSettled([...workbenches].map(disposeWorkbench));
  getWriter("projects")?.truncateAndWrite([]);
  getWriter("sessions")?.truncateAndWrite([]);
  getWriter("workspaces")?.truncateAndWrite([]);
  getWriter("workspace_sessions")?.truncateAndWrite([]);
  const failures = disposals.flatMap((disposal) => (disposal.status === "rejected" ? [disposal.reason] : []));
  if (failures.length) throw new AggregateError(failures, "Failed to dispose dashboard workbench fixtures");
});
describe("createDashboardWorkbench restoration", () => {
  test("starting a workbench cannot overwrite a newer layout saved by another project", async () => {
    const key = `${dashboardWorkbenchStorageNamespace}:layout:workbench-mode:["other","project"]`;
    const storage = { ...createStorage(), length: 1, key: () => key };
    const tab = { widgetId: "tool", contributionId: "tool" };
    const saved = (widget: typeof tab) =>
      JSON.stringify({
        version: 5,
        layout: {
          regions: {
            side: { id: "side", widgets: [], visible: false },
            secondary: { id: "secondary", widgets: [widget], visible: true },
          },
        },
      });
    storage.setItem(key, saved(tab));
    const workbench = createDashboardWorkbench({ storage, layoutDebounceMs: 1000 });
    const newer = saved({ ...tab, widgetId: "replacement" });
    storage.setItem(key, newer);
    await disposeWorkbench(workbench);
    expect(storage.getItem(key)).toBe(newer);
  });

  test("restores the chosen status bar order when the dashboard starts again", async () => {
    const storage = createStorage();
    const registerIndicators = (workbench: ReturnType<typeof createDashboardWorkbench>) => {
      for (const id of ["connection", "performance"]) {
        workbench.views.registerView({ id, title: id, body: { kind: "react", render: () => null } });
        workbench.statusBar.registerItem({ id, viewId: id, slot: "trailing" });
      }
    };
    const first = createDashboardWorkbench({ storage });
    registerIndicators(first);
    first.statusBar.reorderItem("performance", { beforeItemId: "connection" });
    await disposeWorkbench(first);
    const restored = createDashboardWorkbench({ storage });
    registerIndicators(restored);
    expect(restored.statusBar.listVisibleItems("trailing").map((item) => item.id)).toEqual([
      "performance",
      "connection",
    ]);
    await disposeWorkbench(restored);
  });

  test.each([
    ["sessions", "session-composer"],
  ])("opens the project and %s page named in the URL", async (path, pageId) => {
    const storage = createStorage();
    createDashboardProjectSelectionPersistence({
      namespace: dashboardWorkbenchStorageNamespace,
      storage,
    }).setSelectedProjectId("project-1");
    seedSyncedRows();
    const workbench = createDashboardWorkbench({
      storage,
      pageLocationBrowser: browserAt(`/projects/project-2/${path}`),
    });
    await flushMicrotasks();

    expect(getDashboardSelectedProjectId(workbench)).toBe("project-2");
    expect(workbench.pages.store.getState().location?.page.id).toBe(pageId);
    await disposeWorkbench(workbench);
  });

  test("keeps each project's Side Panel presentation when switching projects", async () => {
    const storage = createStorage();
    seedSyncedRows();
    const workbench = createDashboardWorkbench({ storage });
    await selectProject(workbench, "project-2");
    workbench.sidePanel.setMode("attached");
    await selectProject(workbench);
    expect(workbench.sidePanel.getMode()).toBe("closed");
    workbench.sidePanel.setMode("floating");
    workbench.sidePanel.setMode("closed");
    await selectProject(workbench, "project-2");
    expect(workbench.sidePanel.getMode()).toBe("attached");
  });

  test("restores each project's Side Panel presentation after reload", async () => {
    const storage = createStorage();
    seedSyncedRows();
    const first = createDashboardWorkbench({ storage });
    await selectProject(first, "project-2");
    first.sidePanel.setMode("attached");
    await selectProject(first);
    first.sidePanel.setMode("attached");
    first.sidePanel.setMode("closed");
    await disposeWorkbench(first);
    const second = createDashboardWorkbench({ storage });
    await flushMicrotasks();
    expect(second.settings.getSection("project")?.ownerId).toBe("dashboard.settings");
    expect(second.sidePanel.getMode()).toBe("closed");
    await selectProject(second, "project-2");
    expect(second.sidePanel.getMode()).toBe("attached");
    await selectProject(second);
    expect(second.sidePanel.getMode()).toBe("closed");
  });

  test("restores project chrome changed on a page after reload", async () => {
    const storage = createStorage();
    seedSyncedRows();
    const first = createDashboardWorkbench({ storage });
    await selectProject(first);
    await flushMicrotasks();
    first.layout.setRegionSize("sidenav", 333);
    await disposeWorkbench(first);
    const second = createDashboardWorkbench({ storage });
    await flushMicrotasks();
    expect(second.layout.getLayout().regions.sidenav.size).toBe(333);
  });

  test("restores the Side Panel presentation and its session", async () => {
    const storage = createStorage();
    seedSyncedRows();
    const first = createDashboardWorkbench({ storage });
    await selectProject(first);
    await flushMicrotasks();
    await first.commands.executeCommand("dashboard.openSessionPanel", { resource: sessionResource });
    first.sidePanel.setMode("attached");
    await disposeWorkbench(first);
    const second = createDashboardWorkbench({ storage });
    await flushMicrotasks();
    expect(second.sidePanel.getMode()).toBe("attached");
    expect(sidePanelSessionUris(second)).toEqual([resourceKey(sessionResource)]);
    expect(second.layout.listPanelInstances("side")[0]?.tabRetention).toBe("preview");
  });
  test("ignores a persisted session that no longer exists", async () => {
    const storage = createStorage();
    seedSyncedRows();
    const first = createDashboardWorkbench({ storage });
    await selectProject(first);
    await flushMicrotasks();
    await first.commands.executeCommand("dashboard.openSessionPanel", { resource: sessionResource });
    getWriter("sessions")?.truncateAndWrite([]);
    const second = createDashboardWorkbench({ storage });
    await flushMicrotasks();
    expect(sidePanelSessionUris(second)).toEqual([]);
  });
  test("restores a persisted primary view before its Side Panel session", async () => {
    const storage = createStorage();
    seedSyncedRows();
    const first = createDashboardWorkbench({ storage });
    await selectProject(first);
    await flushMicrotasks();
    openWorkspaceFixture(first);
    await flushMicrotasks();
    await first.commands.executeCommand("dashboard.openSessionPanel", { resource: sessionResource });
    await disposeWorkbench(first);
    const second = createDashboardWorkbench({ storage });
    await flushMicrotasks();
    expect(second.pages.store.getState().location?.page).toEqual({
      kind: "page",
      extensionId: "pstdio.workspaces",
      id: "workspaces",
    });
    expect(sidePanelSessionUris(second)).toEqual([resourceKey(sessionResource)]);
  });
  test("restores an explicitly relocated session in Side without duplicating it in Main", async () => {
    const storage = createStorage();
    seedSyncedRows();
    const first = createDashboardWorkbench({ storage });
    await selectProject(first);
    await flushMicrotasks();
    openSessionsPage(first, sessionResource);
    await first.commands.executeCommand("dashboard.openSessionPanel", { resource: sessionResource });
    expect(sidePanelSessionUris(first)).toEqual([resourceKey(sessionResource)]);
    expect(first.pages.store.getState().location?.resource).toBeUndefined();
    await disposeWorkbench(first);
    const second = createDashboardWorkbench({ storage });
    await flushMicrotasks();
    expect(second.pages.store.getState().location?.resource).toBeUndefined();
    expect(second.layout.listPanelInstances("main").some((panel) => panel.resource?.id === sessionResource.id)).toBe(
      false,
    );
    expect(sidePanelSessionUris(second)).toEqual([resourceKey(sessionResource)]);
  });
  test("a link that starts the desktop app opens its extension in that project's tab only", async () => {
    seedSyncedRows();
    const pageLocationBrowser = browserAt("/projects/project-1/extensions/acme.notes");
    const openTab = (projectId: string, active: boolean) =>
      createDashboardWorkbench({
        active,
        projectId,
        projectTabs: { select: () => undefined, clear: () => undefined },
        pageLocationBrowser,
        storage: createStorage(),
      });
    const openedExtension = (workbench: ReturnType<typeof createDashboardWorkbench>) =>
      workbench.layout.getLayout().regions.overlay.widgets[0]?.resource?.id;
    const background = openTab("project-1", false);
    const other = openTab("project-2", true);
    expect(pageLocationBrowser.current().url).toBe("/projects/project-1/extensions/acme.notes");
    const linked = openTab("project-1", true);
    await selectProject(linked);
    await flushMicrotasks();
    expect(openedExtension(linked)).toBe("extension:acme.notes");
    expect(openedExtension(background)).toBeUndefined();
    expect(openedExtension(other)).toBeUndefined();
    expect(pageLocationBrowser.current().url).not.toContain("acme.notes");
  });
});
