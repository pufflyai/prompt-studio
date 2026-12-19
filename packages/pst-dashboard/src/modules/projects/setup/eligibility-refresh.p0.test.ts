import { expect, test } from "bun:test";
import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { selectDashboardProject } from "@/shared/app/project-context";
import { emptyDashboardExtensionMetadata } from "@/shared/extensions/workbench-extension-contributions";
import { createWorkbench } from "@/workbench/public/index";
import { createExtensionsModule } from "../../extensions/module";
import { emptyAppearance, flushMicrotasks, metadata } from "../../extensions/module-test-fixtures";
import { createProjectOpeningModule } from "./module";

test("same-project removal waits for the latest metadata without opening stale setup", async () => {
  const projectId = "setup-removal-refresh";
  const workbench = createWorkbench();
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.modes.setActiveMode("project");
  selectDashboardProject(workbench, { id: projectId, name: "Setup refresh" });
  const available = {
    ...metadata,
    projectSetups: [
      {
        extensionId: metadata.extensions[0].id,
        view: {
          extensionId: metadata.extensions[0].id,
          kind: "view" as const,
          id: "labPage",
        },
      },
    ],
  } satisfies WorkbenchExtensionMetadata;
  let initial = true;
  const refreshes: ReturnType<typeof Promise.withResolvers<WorkbenchExtensionMetadata>>[] = [];
  const latestStarted = Promise.withResolvers<void>();
  const extensions = workbench.registerModule(
    createExtensionsModule({
      loadAppearance: async () => emptyAppearance,
      loadMetadata: () => {
        if (initial) {
          initial = false;
          return Promise.resolve(available);
        }
        const request = Promise.withResolvers<WorkbenchExtensionMetadata>();
        refreshes.push(request);
        if (refreshes.length === 2) latestStarted.resolve();
        return request.promise;
      },
    }),
  );
  const opening = createProjectOpeningModule();
  const setup = workbench.registerModule(opening.module);
  const owner = getRuntimeCollections();
  owner.getCollection("extension_instances");
  const writer = owner.getWriter("extension_instances")!;
  try {
    await flushMicrotasks();
    await flushMicrotasks();
    writer.upsert({ id: projectId });
    await flushMicrotasks();
    // Installed contributions remain live during refresh; they are not fresh setup eligibility.
    expect(workbench.views.getView(metadata.views[0].id)).toBeDefined();
    const pending = opening.open(Promise.resolve({ id: projectId, created: true }));
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    writer.upsert({ id: projectId, enabled: false });
    await flushMicrotasks();
    refreshes[0]!.resolve(available);
    await latestStarted.promise;
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    refreshes[1]!.resolve(emptyDashboardExtensionMetadata);
    await pending;
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    expect(workbench.views.getView(metadata.views[0].id)).toBeUndefined();
  } finally {
    for (const request of refreshes) request.resolve(emptyDashboardExtensionMetadata);
    setup.dispose();
    extensions.dispose();
    writer.remove(projectId);
  }
});

test("failed initial registration keeps the opening until project tools can load", async () => {
  const projectId = "setup-load-recovery";
  const workbench = createWorkbench();
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.modes.setActiveMode("project");
  selectDashboardProject(workbench, { id: projectId, name: "Retry" });
  let fail = true;
  const extensions = workbench.registerModule(
    createExtensionsModule({
      loadAppearance: async () => emptyAppearance,
      loadMetadata: async () => {
        if (fail) throw new Error("offline");
        const extensionId = metadata.extensions[0].id;
        return {
          ...metadata,
          projectSetups: [{ extensionId, view: { kind: "view" as const, extensionId, id: "labPage" } }],
        };
      },
    }),
  );
  const opening = createProjectOpeningModule();
  const setup = workbench.registerModule(opening.module);
  try {
    await opening.open(Promise.resolve({ id: projectId, created: true }));
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    const retry = workbench.notifications
      .listNotifications()
      .flatMap((n) => n.actions ?? [])
      .find((a) => a.commandId === "dashboard.retryProjectTools");
    expect(retry).toBeDefined();
    fail = false;
    await workbench.commands.executeCommand(retry!.commandId);
    await flushMicrotasks();
    await flushMicrotasks();
    expect(workbench.layout.getActivePanel("overlay")?.viewId).toBe(metadata.views[0].id);
  } finally {
    setup.dispose();
    extensions.dispose();
  }
});

test("a manual request during a failed warm refresh offers retry without using stale setup", async () => {
  const projectId = "setup-warm-failure";
  const workbench = createWorkbench();
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.modes.setActiveMode("project");
  selectDashboardProject(workbench, { id: projectId, name: "Retry" });
  const extensionId = metadata.extensions[0].id;
  const refresh = Promise.withResolvers<WorkbenchExtensionMetadata>();
  let calls = 0;
  const extensions = workbench.registerModule(
    createExtensionsModule({
      loadAppearance: async () => emptyAppearance,
      loadMetadata: async () =>
        ++calls === 2
          ? refresh.promise
          : {
              ...metadata,
              projectSetups: [{ extensionId, view: { kind: "view" as const, extensionId, id: "labPage" } }],
            },
    }),
  );
  const setup = workbench.registerModule(createProjectOpeningModule().module);
  try {
    await flushMicrotasks();
    await flushMicrotasks();
    await workbench.commands.executeCommand("dashboard.retryProjectTools");
    const opened = workbench.commands.executeCommand("dashboard.openProjectSetup");
    refresh.reject(new Error("offline"));
    await opened;
    expect(workbench.layout.getActivePanel("overlay")).toBeUndefined();
    expect(
      workbench.notifications
        .listNotifications()
        .some((n) => n.actions?.[0]?.commandId === "dashboard.retryProjectTools"),
    ).toBe(true);
    await workbench.commands.executeCommand("dashboard.retryProjectTools");
    await flushMicrotasks();
    await flushMicrotasks();
    expect(workbench.layout.getActivePanel("overlay")?.viewId).toBe(metadata.views[0].id);
  } finally {
    setup.dispose();
    extensions.dispose();
  }
});
