import { expect, test } from "bun:test";
import { createDesktopWorkbenchStorage, scopeDesktopWorkbenchStorage } from "@/lib/desktop-workbench-storage";
import { resolveDashboardStorage } from "@/shared/app/dashboard-storage";
import { selectDashboardProject } from "@/shared/app/project-context";
import {
  clearDashboardExtensionsReadyProject,
  setDashboardExtensionsReadyProject,
} from "@/shared/extensions/extension-readiness";
import {
  emptyDashboardExtensionMetadata,
  setCachedDashboardExtensionMetadata,
} from "@/shared/extensions/workbench-extension-contributions";
import { createWorkbench, type LayoutPersistenceAdapter, type WorkbenchLayout } from "@/workbench/public/index";
import { createProjectOpeningModule } from "./module";
import { createProjectSetupHandoff, type ProjectSetupHandoff } from "./project-setup-handoff";

const fixture = (
  layoutPersistence?: LayoutPersistenceAdapter,
  handoff?: ProjectSetupHandoff,
  storage = resolveDashboardStorage(undefined),
) => {
  const workbench = createWorkbench({ layoutPersistence });
  workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
  workbench.modes.setActiveMode("project");
  const opening = createProjectOpeningModule({ handoff, storage });
  const registration = workbench.registerModule(opening.module);
  const ready = (ids: string[] = ["example.setup"], track = false) => {
    for (const id of ids)
      if (!workbench.views.getView(`${id}.view.setup`))
        workbench.views.registerView({
          id: `${id}.view.setup`,
          title: "Example setup",
          body: { kind: "react", render: () => null },
        });
    setCachedDashboardExtensionMetadata("created", {
      ...emptyDashboardExtensionMetadata,
      commands: track
        ? ids.map((extensionId) => ({
            id: `${extensionId}.command.project-setup-status`,
            extensionId,
            title: "Status",
            readOnly: true as const,
          }))
        : [],
      projectSetups: ids.map((extensionId) => ({
        extensionId,
        view: { extensionId, kind: "view", id: "setup" },
      })),
    });
    setDashboardExtensionsReadyProject(workbench, "created");
  };
  return { workbench, opening, registration, ready };
};

test("waits for project creation and authoritative enabled setup before showing an overlay", async () => {
  const { workbench, opening, registration, ready } = fixture();
  const project = Promise.withResolvers<{ id: string; created: boolean }>();
  try {
    const pending = opening.open(project.promise);
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    project.resolve({ id: "created", created: true });
    await Promise.resolve();
    selectDashboardProject(workbench, { id: "created", name: "Created" });
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    ready();
    await pending;
    expect(workbench.layout.getActivePanel("overlay")?.viewId).toBe("example.setup.view.setup");
  } finally {
    registration.dispose();
  }
});

test("a desktop tab shows the setup of the project another tab created", async () => {
  const handoff = createProjectSetupHandoff();
  const creator = fixture(undefined, handoff);
  try {
    await creator.opening.open(Promise.resolve({ id: "created", created: true }));
    const created = fixture(undefined, handoff);
    try {
      selectDashboardProject(created.workbench, { id: "created", name: "Created" });
      created.ready();
      await Bun.sleep(0);
      expect(created.workbench.layout.getActivePanel("overlay")?.viewId).toBe("example.setup.view.setup");
      expect(creator.workbench.layout.getActivePanel("overlay")).toBeUndefined();
    } finally {
      created.registration.dispose();
    }
  } finally {
    creator.registration.dispose();
  }
});

test("reopening an existing project's folder does not replay setup", async () => {
  const { workbench, opening, registration, ready } = fixture();
  try {
    selectDashboardProject(workbench, { id: "created", name: "Created" });
    ready();
    await opening.open(Promise.resolve({ id: "created", created: false }));
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    ready();
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
  } finally {
    registration.dispose();
  }
});

test("a dismissed eligible setup never reopens on later metadata refresh", async () => {
  const { workbench, opening, registration, ready } = fixture();
  try {
    selectDashboardProject(workbench, { id: "created", name: "Created" });
    ready();
    await opening.open(Promise.resolve({ id: "created", created: true }));
    const placement = workbench.layout.getActivePanel("overlay")!;
    workbench.overlays.closeOverlay(placement.instanceId);
    ready();
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
  } finally {
    registration.dispose();
  }
});

test("an unrelated project switch cancels the pending setup handoff", async () => {
  const { workbench, opening, registration, ready } = fixture();
  const project = Promise.withResolvers<{ id: string; created: boolean }>();
  try {
    const pending = opening.open(project.promise);
    selectDashboardProject(workbench, { id: "other", name: "Other" });
    project.resolve({ id: "created", created: true });
    ready();
    await pending;
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
  } finally {
    registration.dispose();
  }
});

test("disabling or removing the active setup contribution closes its overlay", async () => {
  const { workbench, opening, registration, ready } = fixture();
  try {
    const pending = opening.open(Promise.resolve({ id: "created", created: true }));
    await Promise.resolve();
    selectDashboardProject(workbench, { id: "created", name: "Created" });
    ready();
    await pending;
    expect(workbench.layout.getActivePanel("overlay")?.viewId).toBe("example.setup.view.setup");
    ready([]);
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
  } finally {
    registration.dispose();
  }
});

test("an opening with no eligible setup remains absent across persistence scopes", async () => {
  const { workbench, opening, registration, ready } = fixture();
  workbench.host.setPersistenceScope("project/previous");
  const project = Promise.withResolvers<{ id: string; created: boolean }>();
  try {
    const pending = opening.open(project.promise);
    workbench.host.setPersistenceScope(undefined);
    project.resolve({ id: "created", created: true });
    await Promise.resolve();
    selectDashboardProject(workbench, { id: "created", name: "Created" });
    workbench.host.setPersistenceScope("project/created");
    ready([]);
    await pending;
    workbench.host.setPersistenceScope("project/previous");
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
  } finally {
    registration.dispose();
  }
});

test("completed setup ownership is cleaned before late metadata restores a snapshot", async () => {
  const saved = new Map<string, WorkbenchLayout>();
  const persistence = {
    getLayout: (scope?: string) => saved.get(scope ?? "global"),
    setLayout: (layout: WorkbenchLayout, scope?: string) => {
      saved.set(scope ?? "global", structuredClone(layout));
    },
  };
  const first = fixture(persistence);
  selectDashboardProject(first.workbench, { id: "created", name: "Created" });
  first.ready(["example.reload"]);
  await first.opening.open(Promise.resolve({ id: "created", created: true }));
  first.workbench.views.registerView({
    id: "ordinary",
    title: "Ordinary dialog",
    body: { kind: "react", render: () => null },
  });
  first.workbench.overlays.registerOverlay({ id: "ordinary", viewId: "ordinary" });
  const ordinary = first.workbench.overlays.openOverlay("ordinary");
  first.workbench.host.setPersistenceScope("project/created");
  first.workbench.overlays.closeOverlay(first.workbench.layout.getActivePanel("overlay")!.instanceId);
  first.registration.dispose();
  const snapshot = structuredClone(saved.get("global")!);
  expect(snapshot.regions.overlay.widgets.some((w) => w.viewId === "example.reload.view.setup")).toBe(true);
  const restored = fixture(persistence);
  try {
    expect(restored.workbench.layout.getLayout().regions.overlay.widgets.map((w) => w.widgetId)).toEqual([ordinary]);
    // applyMetadata commits registrations/metadata before replaying its captured layout.
    restored.workbench.views.registerView({
      id: "ordinary",
      title: "Ordinary dialog",
      body: { kind: "react", render: () => null },
    });
    restored.workbench.overlays.registerOverlay({ id: "ordinary", viewId: "ordinary" });
    selectDashboardProject(restored.workbench, { id: "created", name: "Created" });
    restored.ready(["example.reload"]);
    restored.workbench.layout.restoreLayout(snapshot);
    expect(restored.workbench.layout.getLayout().regions.overlay.widgets.map((w) => w.widgetId)).toEqual([ordinary]);
  } finally {
    restored.registration.dispose();
  }
});

test("a ready project can explicitly resume and dismiss setup without replay on refresh", async () => {
  const { workbench, registration, ready } = fixture();
  try {
    selectDashboardProject(workbench, { id: "created", name: "Returning" });
    ready();
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    await workbench.commands.executeCommand("dashboard.openProjectSetup");
    const panel = workbench.layout.getActivePanel("overlay")!;
    expect(panel?.viewId).toBe("example.setup.view.setup");
    expect(panel.closable).toBe(true);
    workbench.overlays.closeOverlay(panel.instanceId);
    ready();
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    ready([]);
    expect(workbench.commands.getCommand("dashboard.openProjectSetup")).toBeUndefined();
  } finally {
    registration.dispose();
  }
});

test("an interrupted setup resumes once while a completed retry stays closed", async () => {
  const { workbench, registration, ready, opening } = fixture();
  try {
    let status = "started";
    workbench.commands.registerCommand(
      { id: "example.setup.command.project-setup-status", label: "Setup status" },
      { execute: () => status },
    );
    selectDashboardProject(workbench, { id: "created", name: "Returning" });
    ready(["example.setup"], true);
    await Bun.sleep(0);
    const panel = workbench.layout.getActivePanel("overlay")!;
    expect(panel?.viewId).toBe("example.setup.view.setup");
    workbench.overlays.closeOverlay(panel.instanceId);
    ready(["example.setup"], true);
    await Bun.sleep(0);
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    status = "completed";
    await opening.open(Promise.resolve({ id: "created", created: true }));
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
  } finally {
    registration.dispose();
  }
});

test("a first-opening retry reaches a desktop tab that already selected the project", async () => {
  const handoff = createProjectSetupHandoff();
  const creator = fixture(undefined, handoff);
  const target = fixture(undefined, handoff);
  try {
    selectDashboardProject(target.workbench, { id: "created", name: "Returning" });
    target.ready();
    await creator.opening.open(Promise.resolve({ id: "created", created: true }));
    expect(target.workbench.layout.getActivePanel("overlay")?.viewId).toBe("example.setup.view.setup");
  } finally {
    creator.registration.dispose();
    target.registration.dispose();
  }
});

test("a broken setup offers extension recovery without trapping the project", async () => {
  const { workbench, registration } = fixture();
  try {
    selectDashboardProject(workbench, { id: "created", name: "Returning" });
    setCachedDashboardExtensionMetadata("created", {
      ...emptyDashboardExtensionMetadata,
      diagnostics: [
        {
          severity: "error",
          code: "extension_import_failed",
          extensionId: "pstdio.onboarding",
          message: "Failed to import",
        },
      ],
    });
    setDashboardExtensionsReadyProject(workbench, "created");
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    expect(workbench.notifications.listNotifications()[0]?.actions?.[0]?.commandId).toBe("dashboard.openExtensions");
  } finally {
    registration.dispose();
  }
});

test("an active setup that fails to import on refresh offers repair", async () => {
  const { workbench, registration, ready } = fixture();
  try {
    selectDashboardProject(workbench, { id: "created", name: "Returning" });
    ready(["pstdio.onboarding"]);
    await workbench.commands.executeCommand("dashboard.openProjectSetup");
    expect(workbench.layout.getActivePanel("overlay")).toBeDefined();
    setCachedDashboardExtensionMetadata("created", {
      ...emptyDashboardExtensionMetadata,
      diagnostics: [
        {
          severity: "error",
          code: "extension_import_failed",
          extensionId: "pstdio.onboarding",
          message: "Failed to import",
        },
      ],
    });
    setDashboardExtensionsReadyProject(workbench, "created");
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    expect(workbench.notifications.listNotifications()[0]?.actions?.[0]?.commandId).toBe("dashboard.openExtensions");
  } finally {
    registration.dispose();
  }
});

test("reload before the setup webview saves its first step retains the opening", async () => {
  const durable = (await createDesktopWorkbenchStorage({
    getWorkbenchState: async () => ({ values: {} }),
    setWorkbenchItem: async () => {},
  }))!;
  const openTab = (offline = false) => {
    const tab = fixture(
      undefined,
      undefined,
      scopeDesktopWorkbenchStorage(durable, resolveDashboardStorage(undefined)),
    );
    tab.workbench.commands.registerCommand(
      { id: "example.setup.command.project-setup-status", label: "Status" },
      {
        execute: () => {
          if (offline) throw new Error("offline");
          return "new";
        },
      },
    );
    selectDashboardProject(tab.workbench, { id: "created", name: "New" });
    tab.ready(["example.setup"], true);
    return tab;
  };
  const first = openTab();
  await first.opening.open(Promise.resolve({ id: "created", created: true }));
  first.registration.dispose();
  const interrupted = openTab(true);
  await Bun.sleep(0);
  expect(interrupted.workbench.layout.getActivePanel("overlay")).toBeUndefined();
  interrupted.registration.dispose();
  const restored = openTab();
  try {
    await Bun.sleep(0);
    expect(restored.workbench.layout.getActivePanel("overlay")?.viewId).toBe("example.setup.view.setup");
  } finally {
    restored.registration.dispose();
  }
});

test("settings can request setup while the same project's catalog refreshes", async () => {
  const { workbench, ready, registration } = fixture();
  try {
    selectDashboardProject(workbench, { id: "created", name: "New" });
    ready();
    clearDashboardExtensionsReadyProject(workbench);
    const open = workbench.commands.executeCommand("dashboard.openProjectSetup");
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    ready();
    await open;
    expect(workbench.layout.getActivePanel("overlay")?.viewId).toBe("example.setup.view.setup");
  } finally {
    registration.dispose();
  }
});

test("an unavailable intent store does not block automatic or explicit setup", async () => {
  const { workbench, registration, opening, ready } = fixture(undefined, undefined, {
    getItem: () => null,
    setItem: () => {
      throw new Error("Quota exceeded");
    },
  });
  try {
    selectDashboardProject(workbench, { id: "created", name: "Returning" });
    ready();
    await opening.open(Promise.resolve({ id: "created", created: true }));
    const first = workbench.layout.getActivePanel("overlay")!;
    expect(first).toBeDefined();
    workbench.overlays.closeOverlay(first.instanceId);
    await workbench.commands.executeCommand("dashboard.openProjectSetup");
    expect(workbench.layout.getActivePanel("overlay")).toBeDefined();
  } finally {
    registration.dispose();
  }
});
