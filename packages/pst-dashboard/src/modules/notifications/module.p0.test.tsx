import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import { getRuntimeCollections, getWriter } from "@/lib/sync/collections";
import { dashboardCommandIds } from "@/shared/app/commands";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import { receiveSettings } from "@/shared/settings/synced-settings";
import { createWorkbench, getWorkbenchOperations, operationSubject } from "@/workbench/public/index";
import { createNotificationsModule } from "./module";

afterEach(() => getWriter("settings")!.remove("global"));

beforeEach(() => {
  const account = spyOn(getRuntimeApiClient(getRuntimeCollections()).account, "status").mockResolvedValue({
    login: null,
    features: null,
    cloudProjects: [],
    cloudProjectsLoaded: true,
  });
  return () => account.mockRestore();
});

test("exposes the notification center only while opted in", async () => {
  const workbench = createWorkbench();
  const registration = workbench.registerModule(createNotificationsModule());
  const id = dashboardWidgetIds.notificationsModal;
  expect(workbench.overlays.getOverlay(id)).toBeUndefined();
  expect(workbench.commands.getCommand(dashboardCommandIds.openNotifications)).toBeUndefined();
  expect(() => workbench.overlays.openOverlay(id)).toThrow();
  for (let index = 0; index < 2; index++) {
    receiveSettings({
      max_concurrent_sessions: null,
      notifications_enabled: true,
      machine_tokens_enabled: false,
      teams_enabled: false,
      managed_extensions_enabled: false,
    });
    expect(workbench.overlays.getOverlay(id)).toBeDefined();
    await workbench.commands.executeCommand(dashboardCommandIds.openNotifications);
    expect(workbench.layout.getLayout().regions.overlay.widgets).toHaveLength(1);
    receiveSettings({
      max_concurrent_sessions: null,
      notifications_enabled: false,
      machine_tokens_enabled: false,
      teams_enabled: false,
      managed_extensions_enabled: false,
    });
    expect(workbench.layout.getLayout().regions.overlay.widgets).toHaveLength(0);
    expect(workbench.overlays.getOverlay(id)).toBeUndefined();
    expect(workbench.commands.getCommand(dashboardCommandIds.openNotifications)).toBeUndefined();
    expect(() => workbench.overlays.openOverlay(id)).toThrow();
  }
  registration.dispose();
});

test("an unconfirmed notification opt-in does not expose the inbox after reconnecting", async () => {
  const workbench = createWorkbench();
  const saved = {
    max_concurrent_sessions: null,
    notifications_enabled: false,
    machine_tokens_enabled: false,
    teams_enabled: false,
    managed_extensions_enabled: false,
  };
  receiveSettings(saved);
  workbench.registerModule(createNotificationsModule());
  const operations = getWorkbenchOperations(getDashboardScopedQueries(getRuntimeCollections()));
  const write = operations.submit({
    domain: "installation.settings",
    title: "Enable notifications",
    subjects: [operationSubject("settings", "global")],
    intent: { notifications_enabled: true },
    releaseOnDiscard: true,
    write: async () => {
      throw new Error("Response lost");
    },
  });
  try {
    expect(workbench.commands.getCommand(dashboardCommandIds.openNotifications)).toBeDefined();
    await expect(write.result).rejects.toThrow("Response lost");
    receiveSettings({ ...saved });
    expect(workbench.commands.getCommand(dashboardCommandIds.openNotifications)).toBeUndefined();
    expect(operations.getSnapshot().recovery.some((entry) => entry.id === write.id)).toBe(true);
  } finally {
    operations.discard(write.id);
    await workbench.dispose();
  }
});
