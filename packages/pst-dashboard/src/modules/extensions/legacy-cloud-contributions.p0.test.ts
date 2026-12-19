import { expect, test } from "bun:test";
import { getWriter } from "@/lib/sync/collections";
import { selectDashboardProject } from "@/shared/app/project-context";
import type { ResolvedWorkbenchExtensionMetadata } from "@/shared/extensions/extension-localization";
import { receiveSettings } from "@/shared/settings/synced-settings";
import { createWorkbench } from "@/workbench/public/index";
import { replaceLegacyCloudContributions } from "./legacy-cloud-contributions";
import { createExtensionsModule } from "./module";
import { emptyAppearance, flushMicrotasks, metadata } from "./module-test-fixtures";

test("the optional Cloud extension's Teams joins the core Cloud settings group", () => {
  const owner = "pstdio.cloud";
  const input = {
    ...metadata,
    settingsSections: [{ id: `${owner}.settings-section.cloud`, extensionId: owner, title: "Cloud" }],
    settingsPanels: ["cloud", "team"].map((id) => ({
      id: `${owner}.settings-panel.${id}`,
      extensionId: owner,
      view: { extensionId: owner, kind: "view" as const, id: id === "cloud" ? "settings" : "team-settings" },
      slot: { id: "global.settingsPanels" },
      section: { extensionId: owner, kind: "settings-section" as const, id: "cloud" },
    })),
  } satisfies ResolvedWorkbenchExtensionMetadata;
  const next = replaceLegacyCloudContributions(input);
  expect(next.settingsPanels.find(({ id }) => id === `${owner}.settings-panel.team`)?.section).toEqual({
    extensionId: "pstdio",
    kind: "settings-section",
    id: "cloud",
  });
  expect(next.settingsPanels.map(({ id }) => id)).toEqual([`${owner}.settings-panel.team`]);
  expect(next.settingsSections).toEqual([]);
});

test("an older Cloud extension retains the management panel containing its project grants", () => {
  const owner = "pstdio.cloud";
  const input = {
    ...metadata,
    views: [{ ...metadata.views[0]!, id: `${owner}.view.settings`, extensionId: owner, title: "Cloud" }],
    settingsPanels: ["cloud", "team"].map((id) => ({
      id: `${owner}.settings-panel.${id}`,
      extensionId: owner,
      view: { extensionId: owner, kind: "view" as const, id: id === "cloud" ? "settings" : "team-settings" },
      slot: { id: "global.settingsPanels" },
    })),
  } satisfies ResolvedWorkbenchExtensionMetadata;
  const next = replaceLegacyCloudContributions(input);
  expect(next.settingsPanels.find(({ id }) => id === `${owner}.settings-panel.cloud`)?.section).toEqual({
    extensionId: "pstdio",
    kind: "settings-section",
    id: "cloud",
  });
  expect(next.views[0]?.title).toBe("Cloud management");
});

test("hosts without built-in Cloud keep the extension's complete Cloud controls", () => {
  const owner = "pstdio.cloud";
  const input = {
    ...metadata,
    statusBarItems: [
      {
        id: `${owner}.status-bar-item.cloud`,
        extensionId: owner,
        view: { extensionId: owner, kind: "view", id: "status" },
        slot: { id: "statusBar.trailing" },
      },
    ],
    settingsSections: [{ id: `${owner}.settings-section.cloud`, extensionId: owner, title: "Cloud" }],
    settingsPanels: ["cloud", "team"].map((id) => ({
      id: `${owner}.settings-panel.${id}`,
      extensionId: owner,
      view: { extensionId: owner, kind: "view" as const, id: id === "cloud" ? "settings" : "team-settings" },
      slot: { id: "global.settingsPanels" },
      section: { extensionId: owner, kind: "settings-section" as const, id: "cloud" },
    })),
  } satisfies ResolvedWorkbenchExtensionMetadata;
  expect(replaceLegacyCloudContributions(input, false)).toBe(input);
});

test("Teams follows confirmed settings while the Cloud extension stays loaded", async () => {
  const workbench = createWorkbench();
  const extensionId = "pstdio.cloud";
  const id = "pstdio.cloud.settings-panel.team";
  const managedId = "pstdio.cloud.settings-panel.managed-extensions";
  const settings = {
    notifications_enabled: false,
    machine_tokens_enabled: false,
    managed_extensions_enabled: false,
    max_concurrent_sessions: null,
  };
  selectDashboardProject(workbench, { id: "flags", name: "Flags" });
  const registration = workbench.registerModule(
    createExtensionsModule({
      loadAppearance: async () => emptyAppearance,
      loadMetadata: async () => ({
        ...metadata,
        commands: [],
        pages: [],
        navigationItems: [],
        extensions: [{ id: extensionId, name: "cloud", displayName: "Cloud", sourcePath: "" }],
        views: [
          {
            ...metadata.views[0]!,
            extensionId,
            id: "pstdio.cloud.view.team-settings",
            localId: "team-settings",
            title: "Teams",
          },
          {
            ...metadata.views[0]!,
            extensionId,
            id: "pstdio.cloud.view.managed-settings",
            localId: "managed-settings",
            title: "Managed extensions",
          },
        ],
        settingsPanels: [
          {
            id,
            extensionId,
            slot: { id: "global.settingsPanels" },
            view: { extensionId, kind: "view", id: "team-settings" },
          },
          {
            id: managedId,
            extensionId,
            slot: { id: "global.settingsPanels" },
            view: { extensionId, kind: "view", id: "managed-settings" },
          },
        ],
      }),
    }),
  );
  try {
    await flushMicrotasks();
    expect(workbench.settings.getPanel(id)).toBeUndefined();
    receiveSettings({ ...settings, teams_enabled: true });
    expect(workbench.settings.getPanel(id)?.title).toBe("Teams");
    expect(workbench.settings.getPanel(managedId)).toBeUndefined();
    receiveSettings({ ...settings, teams_enabled: true, managed_extensions_enabled: true });
    expect(workbench.settings.getPanel(managedId)?.title).toBe("Managed extensions");
    receiveSettings({ ...settings, teams_enabled: false, managed_extensions_enabled: true });
    expect(workbench.settings.getPanel(managedId)).toBeUndefined();
    expect(workbench.settings.getPanel(id)).toBeUndefined();
    registration.dispose();
    receiveSettings({ ...settings, teams_enabled: true });
    expect(workbench.settings.getPanel(id)).toBeUndefined();
  } finally {
    getWriter("settings")!.remove("global");
    await workbench.dispose();
  }
});
