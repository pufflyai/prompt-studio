import { describe, expect, test } from "bun:test";
import { createDashboardSyncWriterProvider } from "@/lib/sync/sync-client";
import { dashboardCommandIds } from "@/shared/app/commands";
import { createWorkbench } from "@/workbench/public/index";
import {
  disposeExtensionContributions,
  localizeDashboardExtensionCommandResponse,
  registerExtensionContributions,
  withDashboardWebviewUrls,
} from "./extension-contribution-registration";
import { metadata, metadataWithLabMode, response } from "./module-test-fixtures";

describe("withDashboardWebviewUrls", () => {
  test("points extension webviews at the configured API origin", () => {
    const runtime = globalThis as typeof globalThis & { __PSTDIO_CONFIG__?: { apiBaseUrl?: string } };
    runtime.__PSTDIO_CONFIG__ = { apiBaseUrl: "http://localhost:19840" };

    try {
      const resolved = withDashboardWebviewUrls(metadataWithLabMode);
      const view = resolved.views.find((candidate) => candidate.localId === "labPage");

      expect(view?.body.kind === "webview" ? view.body.webview.runtimeUrl : undefined).toBe(
        "http://localhost:19840/v1/extensions/runtime",
      );
    } finally {
      delete runtime.__PSTDIO_CONFIG__;
    }
  });
});

describe("registerExtensionContributions", () => {
  test("applies explicit navigation from a registered extension action and returns its data", async () => {
    const workbench = createWorkbench();
    workbench.pageLocations.setProject("project-1");
    const opened: unknown[] = [];
    workbench.commands.registerCommand(
      { id: dashboardCommandIds.openSessionPanel, label: "Open session" },
      {
        execute: (args) => {
          opened.push(args);
        },
      },
    );
    const registration = registerExtensionContributions({
      ctx: workbench,
      metadata,
      projectId: "project-1",
      executeCommand: async () => ({
        ...response,
        outcome: {
          ok: true,
          status: "success",
          value: { type: "session", id: "session-1", title: "Refine ticket", status: "running" },
          navigationRequests: [
            {
              kind: "command",
              target: {
                command: { kind: "command", extensionId: "pstdio", id: dashboardCommandIds.openSessionPanel },
                params: { resource: { type: "session", id: "session-1", label: "Refine ticket" } },
              },
            },
          ],
        },
      }),
    });
    const result = await workbench.commands.executeCommand(metadata.commands[0]!.id);
    expect(result).toMatchObject({ type: "session", id: "session-1", title: "Refine ticket" });
    expect(opened).toMatchObject([{ resource: { type: "session", id: "session-1", label: "Refine ticket" } }]);
    disposeExtensionContributions(registration);
  });

  test("a connection alone gives an enabled tool a project settings page that retires with it", () => {
    const workbench = createWorkbench();
    const extensionId = metadata.extensions[0]!.id;
    const registration = registerExtensionContributions({
      ctx: workbench,
      executeCommand: async () => response,
      projectId: "project-1",
      metadata: {
        ...metadata,
        connections: [
          {
            id: `${extensionId}.connection.reports`,
            extensionId,
            localId: "reports",
            label: "Reports",
            authType: "bearer",
            supportsCheck: false,
          },
        ],
      },
    });
    const panels = workbench.settings.listPanels();
    expect(panels).toMatchObject([
      { kind: "view", section: "extensions", scope: "project", extension: { id: extensionId }, title: "Connections" },
    ]);
    disposeExtensionContributions(registration);
    expect(workbench.settings.listPanels()).toHaveLength(0);
  });

  test("a tool with fields and a connection gets General and Connections pages under the same owner", () => {
    const workbench = createWorkbench();
    const extensionId = metadata.extensions[0]!.id;
    const registration = registerExtensionContributions({
      ctx: workbench,
      executeCommand: async () => response,
      projectId: "project-1",
      metadata: {
        ...metadata,
        settingsDefinitions: [{ extensionId, key: "limit", type: "number", scope: "project" }],
        connections: [
          {
            id: `${extensionId}.connection.crm`,
            extensionId,
            localId: "crm",
            label: "CRM",
            authType: "oauth",
            supportsCheck: false,
          },
        ],
      },
    });
    expect(workbench.settings.listPanels()).toMatchObject([
      { extension: { id: extensionId }, title: "General" },
      { extension: { id: extensionId }, title: "Connections" },
    ]);
    disposeExtensionContributions(registration);
  });

  test("registers a settings placement against the extension View", () => {
    const workbench = createWorkbench();
    const extension = metadata.extensions[0]!;
    const settingsViewId = `${extension.id}.view.settings`;
    const settingsPanelId = `${extension.id}.settings-panel.settings`;
    const settingsMetadata = {
      ...metadata,
      extensions: [{ ...extension, extensionInstanceId: "instance-1", installName: "extension-lab" }],
      views: [
        ...metadata.views,
        {
          id: settingsViewId,
          localId: "settings",
          extensionId: extension.id,
          title: "Lab settings",
          body: {
            kind: "webview" as const,
            webview: {
              entry: { kind: "package-asset" as const, path: "./src/settings.tsx", baseUrl: "file:///extension/" },
              runtimeUrl: "/v1/extensions/runtime",
              moduleUrl: "/v1/extensions/installed/extension-lab/webviews/settings/module.js",
              capabilities: ["files.upload", "files.list", "files.delete"],
            },
          },
        },
      ],
      settingsPanels: [
        {
          id: settingsPanelId,
          extensionId: extension.id,
          view: { extensionId: extension.id, kind: "view" as const, id: "settings" },
          slot: { id: "project.settingsPanels" },
        },
      ],
    };

    const registration = registerExtensionContributions({
      ctx: workbench,
      executeCommand: async () => response,
      metadata: settingsMetadata,
      projectId: "project-1",
    });
    const panel = workbench.settings.getPanel(settingsPanelId);
    expect(panel).toMatchObject({ kind: "view", viewId: settingsViewId });
    expect(workbench.views.getView(settingsViewId)?.body.kind).toBe("webview");
    disposeExtensionContributions(registration);
  });
  test("a storage change refreshes only the views of the project that changed", () => {
    const refreshed = new Map<string, number>();
    const registrations = ["project-1", "project-2"].map((projectId) => {
      const workbench = createWorkbench();
      const refreshView = workbench.views.refreshView;
      workbench.views.refreshView = (viewId, input) => {
        refreshed.set(projectId, (refreshed.get(projectId) ?? 0) + 1);
        refreshView(viewId, input);
      };
      return registerExtensionContributions({
        ctx: workbench,
        executeCommand: async () => response,
        metadata,
        projectId,
      });
    });
    const events = createDashboardSyncWriterProvider().getWriter("extension_events")!;
    events.upsert({ id: "change", eventId: "pstdio.event.storage-changed", projectId: "project-1" });
    expect(Object.fromEntries(refreshed)).toEqual({ "project-1": metadata.views.length });
    for (const registration of registrations) disposeExtensionContributions(registration);
  });
});

describe("localizeDashboardExtensionCommandResponse", () => {
  test("resolves command result labels before native views render them", () => {
    const response = localizeDashboardExtensionCommandResponse({
      extensionId: "pstdio.planner",
      outcome: {
        status: "success",
        value: {
          params: [
            {
              id: "created",
              name: { $l10n: "ticketDetail.createdAt", default: "Created at" },
              type: "property",
              value: "2026-08-26",
            },
          ],
        },
      },
    });

    expect(response.outcome.value.params[0]?.name).toBe("Created at");
  });
});

describe("existing extension behavior during SDK preparation", () => {
  test("opens the session returned by a registered extension action", async () => {
    const workbench = createWorkbench();
    const opened: unknown[] = [];
    workbench.commands.registerCommand(
      { id: dashboardCommandIds.openSessionPanel, label: "Open session" },
      {
        execute: (args) => {
          opened.push(args);
        },
      },
    );
    const registration = registerExtensionContributions({
      ctx: workbench,
      metadata,
      projectId: "project-1",
      executeCommand: async () => ({
        ...response,
        outcome: {
          ok: true,
          status: "success",
          value: { type: "session", id: "session-1", title: "Refine ticket", status: "running" },
        },
      }),
    });
    await workbench.commands.executeCommand(metadata.commands[0]!.id);
    expect(opened).toMatchObject([{ resource: { type: "session", id: "session-1", label: "Refine ticket" } }]);
    disposeExtensionContributions(registration);
  });
});
