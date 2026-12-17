import { afterEach, describe, expect, test } from "bun:test";
import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { getWriter } from "@/lib/sync/collections";
import { dashboardEditableTemplatesContextKey } from "@/shared/extensions/workbench-extension-contributions";
import { receiveSettings } from "@/shared/settings/synced-settings";
import { registerWorkbenchExtensionContributions } from "@/workbench/public/extensions";
import { createWorkbench } from "@/workbench/public/index";
import { WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "@/workbench/public/react";
import { createSettingsModule } from "./module";

describe("createSettingsModule", () => {
  afterEach(() => getWriter("settings")!.remove("global"));

  test("shows the Machine tokens panel only while its flag is on", () => {
    const workbench = createWorkbench();
    const registration = workbench.registerModule(createSettingsModule());
    const machineTokens = () => workbench.settings.listPanels().find((panel) => panel.id === "machine-tokens");
    const settings = {
      max_concurrent_sessions: null,
      notifications_enabled: false,
      teams_enabled: false,
      managed_extensions_enabled: false,
    };

    expect(machineTokens()).toBeUndefined();
    receiveSettings({ ...settings, machine_tokens_enabled: true });
    expect(machineTokens()).toMatchObject({ kind: "view", section: "project", scope: "project" });
    receiveSettings({ ...settings, machine_tokens_enabled: false });
    expect(machineTokens()).toBeUndefined();
    registration.dispose();
  });

  test("widget commands expose only flags and reject unrelated settings", async () => {
    const workbench = createWorkbench();
    workbench.registerModule(createSettingsModule());
    const flags = {
      notifications_enabled: true,
      machine_tokens_enabled: false,
      teams_enabled: true,
      managed_extensions_enabled: false,
    };
    receiveSettings({ ...flags, max_concurrent_sessions: 3 });
    try {
      expect(await workbench.commands.executeCommand("workbench.featureFlags.read")).toEqual(flags);
      for (const patch of [
        {},
        { max_concurrent_sessions: 1 },
        { teams_enabled: "false" },
        { teams_enabled: true, extra: true },
      ]) {
        await expect(workbench.commands.executeCommand("workbench.featureFlags.update", patch)).rejects.toThrow();
      }
    } finally {
      await workbench.dispose();
    }
  });

  test("registers the settings command", () => {
    const workbench = createWorkbench();

    workbench.registerModule(createSettingsModule());

    expect(workbench.commands.getCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID)).toBeDefined();
  });

  test("shared settings shortcuts cover appearance and runtime", () => {
    const workbench = createWorkbench();
    const registration = workbench.registerModule(createSettingsModule());
    const destinations = workbench.keyboard
      .catalog()
      .filter(
        (shortcut) =>
          shortcut.binding.action.kind === "command" &&
          shortcut.binding.action.commandId === WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
      )
      .map((shortcut) => [
        shortcut.keys.join(" "),
        shortcut.binding.action.kind === "command" && shortcut.binding.action.args,
      ]);
    expect(destinations).toEqual(
      expect.arrayContaining([
        ["S I", { panelId: "appearance" }],
        ["MOD+,", { panelId: "runtime" }],
      ]),
    );
    registration.dispose();
  });

  test("registers the workbench and project settings sections", () => {
    const workbench = createWorkbench();

    workbench.registerModule(createSettingsModule());

    const sectionIds = workbench.settings.listSections().map((section) => section.id);
    expect(sectionIds).toContain("workbench");
    expect(sectionIds).toContain("project");
  });

  test("registers Settings once on the shared project sidenav footer", async () => {
    const workbench = createWorkbench();

    workbench.registerModule(createSettingsModule());

    const projectNodes = (
      await workbench.navigationTrees.getSections({ kind: "mode", id: "project", extensionId: "pstdio" }, "footer")
    ).flatMap((section) => section.nodes);
    const sessionNodes = (
      await workbench.navigationTrees.getSections({ kind: "mode", id: "sessions", extensionId: "pstdio" }, "footer")
    ).flatMap((section) => section.nodes);

    expect(projectNodes.map((node) => node.label)).toContain("Settings");
    expect(sessionNodes).toEqual([]);
  });

  test("registers the runtime and templates panels with their scope and kind", () => {
    const workbench = createWorkbench();

    workbench.registerModule(createSettingsModule());

    const panels = workbench.settings.listPanels();
    const runtime = panels.find((panel) => panel.id === "runtime");
    const templates = panels.find((panel) => panel.id === "templates");

    expect(panels.find((panel) => panel.id === "keyboard-shortcuts")).toMatchObject({
      kind: "view",
      scope: "global",
      section: "workbench",
    });
    expect(panels.find((panel) => panel.id === "environment-access")).toMatchObject({
      kind: "view",
      scope: "project",
      section: "project",
    });
    expect(runtime).toMatchObject({ kind: "view", scope: "global" });
    expect(templates).toMatchObject({
      kind: "collection",
      scope: "project",
      when: dashboardEditableTemplatesContextKey,
    });
  });

  test("registers a shared project automation page alongside the folder and danger zone", () => {
    const workbench = createWorkbench();

    workbench.registerModule(createSettingsModule());

    const panels = workbench.settings.listPanels();
    const byId = (id: string) => panels.find((panel) => panel.id === id);

    expect(byId("project-folder")).toMatchObject({ kind: "view", scope: "project" });
    expect(byId("automations")).toMatchObject({ kind: "view", section: "project", scope: "project" });
    expect(byId("danger-zone")).toMatchObject({ kind: "view", scope: "project" });
  });

  test("keeps Danger zone below the panels extensions add to the Project group", () => {
    const workbench = createWorkbench();
    workbench.registerModule(createSettingsModule());
    const extensionId = "pstdio.planner";
    const metadata = {
      extensions: [],
      commands: [],
      diagnostics: [],
      menuContributions: [],
      commandPaletteContributions: [],
      modes: [],
      pages: [],
      views: [
        {
          id: `${extensionId}.view.ticket-tags-settings`,
          localId: "ticket-tags-settings",
          extensionId,
          title: "Ticket tags",
          body: {
            kind: "webview",
            webview: {
              entry: { kind: "package-asset", path: "./src/tags.tsx", baseUrl: "file:///extension/" },
              runtimeUrl: "/v1/extensions/runtime",
              moduleUrl: "/v1/extensions/installed/pstdio-planner/webviews/ticket-tags-settings/module.js",
            },
          },
        },
      ],
      viewMenus: [],
      placements: [],
      resourceKinds: [],
      resourceHierarchyProviders: [],
      navigationItems: [],
      navigationTrees: [],
      statusBarItems: [],
      activityItems: [],
      settingsSections: [],
      settingsPanels: [
        {
          id: `${extensionId}.settings-panel.ticket-tags`,
          extensionId,
          view: { extensionId, kind: "view", id: "ticket-tags-settings" },
          slot: { id: "project.settings" },
        },
      ],
      commandPaletteResources: [],
      keybindings: [],
      settingsDefinitions: [],
    } satisfies WorkbenchExtensionMetadata;

    registerWorkbenchExtensionContributions({
      executeCommand: () => undefined,
      metadata,
      projectId: "project-1",
      settingsSectionId: "project",
      settingsSectionTitle: "Project",
      workbench,
    });

    const projectPanels = workbench.settings
      .listPanels()
      .filter((panel) => panel.section === "project")
      .map((panel) => panel.id);
    expect(projectPanels).toContain(`${extensionId}.settings-panel.ticket-tags`);
    expect(projectPanels.at(-1)).toBe("danger-zone");
  });
});

test("feature flag updates persist one switch and recover from a rejected write", async () => {
  const flags = {
    notifications_enabled: false,
    machine_tokens_enabled: false,
    teams_enabled: false,
    managed_extensions_enabled: false,
  };
  let saved = { ...flags, max_concurrent_sessions: 3 };
  const writes: unknown[] = [];
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      if (request.method === "PATCH") {
        const input = await request.json();
        writes.push(input);
        if (writes.length === 1) {
          started.resolve();
          await release.promise;
          return Response.json({ error: "Save failed" }, { status: 422 });
        }
        saved = { ...saved, ...input };
      }
      return Response.json(saved);
    },
  });
  const runtime = globalThis as typeof globalThis & { __PSTDIO_CONFIG__?: { apiBaseUrl: string } };
  const previous = runtime.__PSTDIO_CONFIG__;
  runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: server.url.origin };
  const workbench = createWorkbench();
  try {
    workbench.registerModule(createSettingsModule());
    const read = () => workbench.commands.executeCommand("workbench.featureFlags.read");
    const patch = { machine_tokens_enabled: true };
    const write = () => workbench.commands.executeCommand("workbench.featureFlags.update", patch);
    expect(await read()).toEqual(flags);
    const first = write();
    await started.promise;
    expect(await read()).toEqual(flags);
    const preview = () => workbench.commands.executeCommand("workbench.featureFlags.read", { includePending: true });
    expect(await preview()).toEqual({ ...flags, ...patch });
    release.resolve();
    await expect(first).rejects.toThrow("Save failed");
    expect(await preview()).toEqual(flags);
    expect(await read()).toEqual(flags);
    expect(workbench.settings.getPanel("machine-tokens")).toBeUndefined();
    expect(await write()).toEqual({ ...flags, ...patch });
    expect(writes).toEqual([patch, patch]);
    expect(workbench.settings.getPanel("machine-tokens")).toBeDefined();
  } finally {
    await workbench.dispose();
    getWriter("settings")?.remove("global");
    if (previous) runtime.__PSTDIO_CONFIG__ = previous;
    else delete runtime.__PSTDIO_CONFIG__;
    release.resolve();
    server.stop(true);
  }
});
