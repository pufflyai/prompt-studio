import { expect, test } from "bun:test";
import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { workbenchSlots } from "@pstdio/sdk/extensions";
import { createWorkbench, getWorkbenchRenderers } from "../../model";
import { buildSettingsTreeBody } from "../../shell/settings/settings-tree";
import { registerWorkbenchExtensionContributions } from "./workbench-extension-host";

const metadataForSlot = (slot: { id: string }): WorkbenchExtensionMetadata => {
  const extensionId = "pstdio.lab";
  const viewId = `${extensionId}.view.workflow`;
  return {
    extensions: [{ id: extensionId, name: "lab", displayName: "Lab", sourcePath: "/lab" }],
    views: [
      {
        id: viewId,
        localId: "workflow",
        extensionId,
        title: "Workflow",
        body: {
          kind: "webview",
          webview: {
            entry: { kind: "package-asset", path: "./workflow.tsx", baseUrl: "file:///lab/" },
            runtimeUrl: "/runtime.html",
            moduleUrl: "/workflow.js",
          },
        },
      },
    ],
    settingsPanels: [
      {
        id: `${extensionId}.settings-panel.workflow`,
        extensionId,
        view: { extensionId, kind: "view", id: "workflow" },
        slot,
      },
    ],
    commands: [],
    menuContributions: [],
    commandPaletteContributions: [],
    modes: [],
    pages: [],
    placements: [],
    resourceKinds: [],
    navigationItems: [],
    navigationTrees: [],
    statusBarItems: [],
    viewMenus: [],
    diagnostics: [],
  };
};

test("extension settings open as a project panel in the shared settings overlay", () => {
  const workbench = createWorkbench();
  const metadata = metadataForSlot(workbenchSlots.extensionSettings);
  registerWorkbenchExtensionContributions({
    metadata,
    workbench,
    projectId: "project-1",
    executeCommand: () => undefined,
  });
  expect(workbench.settings.getPanel("pstdio.lab.settings-panel.workflow")).toMatchObject({
    scope: "project",
    section: "extensions",
  });
  expect(getWorkbenchRenderers(workbench).getRenderer("pstdio.lab.view.workflow")).toBeDefined();
});

for (const projectId of ["project-1", "project-2"]) {
  test(`app-wide settings are global in ${projectId}`, () => {
    const workbench = createWorkbench();
    registerWorkbenchExtensionContributions({
      metadata: metadataForSlot(workbenchSlots.globalSettings),
      workbench,
      projectId,
      executeCommand: () => undefined,
    });
    expect(workbench.settings.getPanel("pstdio.lab.settings-panel.workflow")).toMatchObject({
      scope: "global",
      kind: "view",
    });
  });
}

test("groups custom and unclaimed fields under the extension and keeps equal keys from different owners", async () => {
  const workbench = createWorkbench();
  const metadata = metadataForSlot(workbenchSlots.projectSettings);
  metadata.extensions.push({ id: "other.lab", name: "other", displayName: "Other", sourcePath: "/other" });
  metadata.settingsPanels[0].settingKeys = ["mode"];
  metadata.settingsDefinitions = [
    { extensionId: "pstdio.lab", key: "mode", type: "string", scope: "project" },
    { extensionId: "pstdio.lab", key: "limit", type: "number", scope: "project" },
    { extensionId: "other.lab", key: "mode", type: "string", scope: "device" },
  ];
  const rendered: unknown[] = [];
  const registration = registerWorkbenchExtensionContributions({
    metadata,
    workbench,
    projectId: "project-1",
    executeCommand: () => undefined,
    renderDeclaredSettings: (owner, keys) => rendered.push([owner, keys]),
  });
  const tree = await buildSettingsTreeBody({
    settings: workbench.settings,
    hasProjectScope: true,
    matchesWhen: () => true,
    renderExtensionIcon: (id) => id,
  });
  const nodes = tree[0].nodes;
  expect(nodes.find((node) => node.label === "Lab")?.iconElement).toBe("pstdio.lab");
  expect(nodes.find((node) => node.label === "Other")?.iconElement).toBe("other.lab");
  expect(nodes.find((node) => node.label === "Lab")?.children?.every((node) => !node.iconElement)).toBe(true);
  expect(nodes.map((node) => node.label).sort()).toEqual(["Lab", "Other"]);
  expect(nodes.find((node) => node.label === "Lab")?.children?.map((node) => node.label)).toEqual([
    "Workflow",
    "General",
  ]);
  for (const panel of workbench.settings.listPanels()) {
    if (panel.kind !== "view" || panel.id === metadata.settingsPanels[0].id) continue;
    const view = workbench.views.getView(panel.viewId);
    if (view?.body.kind === "react") view.body.render({} as never);
  }
  expect(rendered).toContainEqual(["pstdio.lab", ["limit"]]);
  expect(rendered).toContainEqual(["other.lab", ["mode"]]);
  registration.dispose();
  expect(workbench.settings.listPanels()).toHaveLength(0);
});

test("an enabled harness has its own import settings without declaring other preferences", () => {
  const workbench = createWorkbench();
  const metadata = metadataForSlot(workbenchSlots.extensionSettings);
  metadata.settingsPanels = [];
  registerWorkbenchExtensionContributions({
    metadata,
    workbench,
    projectId: "project-1",
    executeCommand: () => undefined,
    harnessSettings: (id) => ({ id: `${id}.import`, title: "Import sessions", render: () => null }),
  });
  expect(workbench.settings.getPanel("pstdio.lab.import")).toMatchObject({
    scope: "project",
    section: "extensions",
    extension: { id: "pstdio.lab" },
  });
});
