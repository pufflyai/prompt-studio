import { expect, spyOn, test } from "bun:test";
import { contributionRefId, sessionBrowser, workbenchPages, workbenchPanels } from "@pstdio/sdk/extensions";
import { markHostContext } from "pst-extensions";
import { dashboardCommandIds } from "@/shared/app/commands";
import { createWorkbench } from "@/workbench/public/index";
import { createSessionsModule } from "./module";

test("core keeps identity but no Sessions presentation when the provider is unavailable", () => {
  const wb = createWorkbench();
  const module = wb.registerModule(createSessionsModule());
  expect(wb.resources.getKind("session")).toBeDefined();
  expect(wb.resources.getKind("session-draft")).toBeDefined();
  expect(wb.views.listViews()).toEqual([]);
  expect(wb.modePlacements.listPlacements()).toEqual([]);
  expect(wb.pages.getPage(workbenchPages.session.id)).toBeUndefined();
  module.dispose();
});

test("legacy URLs and saved panels reuse the provider view without duplicate Add choices", () => {
  const wb = createWorkbench();
  const module = wb.registerModule(createSessionsModule());
  const view = wb.views.registerView({
    id: contributionRefId(sessionBrowser.views.conversation),
    title: "Session",
    body: { kind: "react", render: () => null },
  });
  for (const ref of [workbenchPages.session, workbenchPages.newSession, workbenchPages.sessionComposer]) {
    expect(wb.pages.getPage(ref.id)?.main).toMatchObject({ kind: "view", view: sessionBrowser.views.conversation });
  }
  expect(wb.modePlacements.getPlacement(workbenchPanels.projectSession)).toMatchObject({
    id: "dashboard.session-bubble.project",
    addableIn: [],
    item: { kind: "binding", binding: { view: sessionBrowser.views.conversation } },
  });
  expect(wb.views.listViews().map((item) => item.id)).toEqual([contributionRefId(sessionBrowser.views.conversation)]);
  view.dispose();
  expect(wb.modePlacements.listPlacements()).toEqual([]);
  expect(wb.pages.getPage(workbenchPages.session.id)).toBeUndefined();
  const enabledAgain = wb.views.registerView({
    id: contributionRefId(sessionBrowser.views.conversation),
    title: "Session",
    body: { kind: "react", render: () => null },
  });
  expect(wb.pages.getPage(workbenchPages.session.id)?.main).toMatchObject({ view: sessionBrowser.views.conversation });
  module.dispose();
  enabledAgain.dispose();
});

test("deprecated commands pass canonical context and parameters to public provider commands", async () => {
  const wb = createWorkbench();
  const calls: unknown[] = [];
  wb.commands.registerCommand(
    { id: contributionRefId(sessionBrowser.commands.create), label: "New session" },
    {
      execute: (args, context) => {
        calls.push({ args, resource: context?.resource });
      },
    },
  );
  const module = wb.registerModule(createSessionsModule());
  const resource = { type: "session", extensionId: "pstdio", id: "s" };
  await wb.commands.executeCommand(
    dashboardCommandIds.createSession,
    {
      workspace: { type: "workspace", id: "w", device: { id: "device", name: "Laptop", ownerId: "owner" } },
      harnessId: "agent",
      replacePanel: { kind: "page" },
    },
    { resource },
  );
  expect(calls).toEqual([
    {
      resource,
      args: expect.objectContaining({ workspaceId: "w", deviceId: "device", harnessId: "agent", replace: true }),
    },
  ]);
  module.dispose();
});

test("keyboard New session keeps its routed workspace while explicit context takes precedence", async () => {
  const wb = createWorkbench();
  const workspace = { type: "workspace", extensionId: "pstdio", projectId: "p", id: "current" };
  const primary = spyOn(wb, "getPrimaryResource").mockReturnValue(workspace);
  const calls: unknown[] = [];
  wb.commands.registerCommand(
    { id: contributionRefId(sessionBrowser.commands.create), label: "New session" },
    { execute: (_args, context) => calls.push(context?.resource) },
  );
  const module = wb.registerModule(createSessionsModule());
  try {
    await wb.navigation.openTarget({ kind: "command", commandId: dashboardCommandIds.createSession });
    const explicit = { ...workspace, id: "explicit" };
    await wb.commands.executeCommand(dashboardCommandIds.createSession, undefined, { resource: explicit });
    expect(calls).toEqual([workspace, explicit]);
  } finally {
    primary.mockRestore();
    module.dispose();
  }
});

test("New session never borrows a routed device for an explicit workspace or another resource kind", async () => {
  const wb = createWorkbench();
  const remote = { type: "workspace", id: "remote", device: { id: "device", ownerId: "owner", name: "Laptop" } };
  const primary = spyOn(wb, "getPrimaryResource").mockReturnValue(remote);
  const calls: { args: unknown; resource: unknown }[] = [];
  wb.commands.registerCommand(
    { id: contributionRefId(sessionBrowser.commands.create), label: "New session" },
    { execute: (args, context) => calls.push({ args, resource: context?.resource }) },
  );
  const module = wb.registerModule(createSessionsModule());
  try {
    for (const args of [{ workspace: { type: "workspace", id: "local" } }, { workspaceId: "local" }])
      await wb.commands.executeCommand(dashboardCommandIds.createSession, args);
    primary.mockReturnValue({ ...remote, type: "session" });
    await wb.commands.executeCommand(dashboardCommandIds.createSession);
    expect(calls).toEqual([
      { resource: undefined, args: expect.objectContaining({ workspaceId: "local", deviceId: undefined }) },
      { resource: undefined, args: expect.objectContaining({ workspaceId: "local", deviceId: undefined }) },
      { resource: undefined, args: expect.objectContaining({ workspaceId: undefined, deviceId: undefined }) },
    ]);
  } finally {
    primary.mockRestore();
    module.dispose();
  }
});

const productionProvider = async () => {
  const { resolve } = await import("node:path");
  const { loadExtensionSources, normalizeExtensionSources } = await import("pst-extensions");
  const { createWorkbenchExtensionMetadata } = await import("pst-extensions/workbench");
  const loaded = await loadExtensionSources({
    extensionPackages: [
      { path: resolve(import.meta.dir, "../../../../../extensions/pstdio-session-browser"), sourceKind: "local_path" },
    ],
  });
  const runtime = normalizeExtensionSources(loaded.sources, loaded.diagnostics);
  expect(runtime.diagnostics).toEqual([]);
  const metadata = createWorkbenchExtensionMetadata({
    runtime,
    resolveWebview: ({ webview }) => ({
      ...webview,
      runtimeUrl: "/test-assets/runtime.js",
      moduleUrl: "/test-assets/session-view.js",
    }),
  });
  return { runtime, metadata };
};

test("legacy switch and rename collect the actual provider's missing parameters", async () => {
  const { metadata } = await productionProvider();
  const { registerWorkbenchExtensionContributions } = await import("@/workbench/public/extensions");
  const wb = createWorkbench();
  const module = wb.registerModule(createSessionsModule());
  const calls: unknown[] = [];
  const provider = registerWorkbenchExtensionContributions({
    workbench: wb,
    projectId: "p",
    metadata,
    executeCommand: (commandId, body) => {
      calls.push({ commandId, body });
      return {
        commandId,
        extensionId: "pstdio.session-browser",
        outcome: { ok: true, status: "success", value: {} },
      };
    },
  });
  try {
    const resource = { type: "session", extensionId: "pstdio", projectId: "p", id: "saved", label: "Saved" };
    await wb.commands.executeCommand(dashboardCommandIds.switchSession, undefined, { resource });
    expect(calls).toEqual([]);
    expect(wb.commandPalette.getParamsRequest()).toMatchObject({
      record: {
        command: {
          id: "pstdio.session-browser.command.switch",
          params: { session: { type: "resource", resourceType: "session", required: true } },
        },
      },
      context: { resource },
    });
    wb.commandPalette.clearParams();
    await wb.commands.executeCommand(dashboardCommandIds.renameSession, undefined, { resource });
    expect(calls).toEqual([]);
    expect(wb.commandPalette.getParamsRequest()).toMatchObject({
      record: {
        command: {
          id: "pstdio.session-browser.command.rename",
          params: { title: { type: "text", required: true } },
        },
      },
      args: { sessionId: "saved" },
      context: { resource },
    });
    await wb.commands.executeCommand(dashboardCommandIds.renameSession, { title: "Updated" }, { resource });
    expect(calls).toMatchObject([
      {
        commandId: "pstdio.session-browser.command.rename",
        body: { params: { sessionId: "saved", title: "Updated" }, resource },
      },
    ]);
  } finally {
    provider.dispose();
    module.dispose();
  }
});

test("legacy saved panel and page use the installed provider's title, and its view offers New and Switch", async () => {
  const { metadata, runtime } = await productionProvider();
  const { registerWorkbenchExtensionContributions } = await import("@/workbench/public/extensions");
  const { createMemoryStorage, makeCommandContext } = await import("@pstdio/sdk/testing");
  const wb = createWorkbench();
  const module = wb.registerModule(createSessionsModule());
  // Handlers run in extension workers, which give a host-marked ctx its surface.
  const ctx = markHostContext(
    makeCommandContext({
      storage: createMemoryStorage(),
      params: {},
      overrides: { sessions: { get: async () => ({ id: "saved", title: "Saved", status: "completed" }) as never } },
    }),
  );
  const provider = registerWorkbenchExtensionContributions({
    workbench: wb,
    projectId: "p",
    metadata,
    executeCommand: async (commandId, body) => {
      const handler = runtime.privateHandlers.find((item) => item.id === commandId);
      const value = handler ? await handler.handler(ctx, body.params ?? {}) : {};
      return {
        commandId,
        extensionId: "pstdio.session-browser",
        outcome: { ok: true, status: "success", value },
      };
    },
  });
  try {
    const resource = { type: "session", extensionId: "pstdio", projectId: "p", id: "saved", label: "Saved" };
    const instance = {
      instanceId: "restored-legacy-panel",
      resource,
      placementIdentity: {
        kind: "mode",
        modeId: "project",
        placementId: "dashboard.session-bubble.project",
        instanceKey: "saved",
      },
    } as import("@/workbench/public/index").WorkbenchPanelInstance;
    const tab = wb.modePlacements.getPlacement(workbenchPanels.projectSession)?.tab;
    const main = wb.pages.getPage(workbenchPages.session.id)?.main;
    expect(tab).toBeDefined();
    expect(main?.kind === "view" && main.tab).toBeDefined();
    const subscriptions = [tab!.subscribe?.(() => {})];
    try {
      tab!.getSnapshot(instance);
      // The provider's handler answers from its extension worker, which may need to start first.
      for (let attempt = 0; !tab!.getSnapshot(instance).label && attempt < 200; attempt++) await Bun.sleep(25);
      for (const presentation of [tab, main?.kind === "view" ? main.tab : undefined]) {
        expect(presentation!.getSnapshot(instance)).toMatchObject({ label: "Saved" });
      }
      const live = wb.views.getView("pstdio.session-browser.view.conversation")?.content?.live;
      expect(live).toBeDefined();
      subscriptions.push(live!.subscribe?.(() => {}));
      const buttons = () => live!.getSnapshot(instance).content?.flatMap((group) => group.rows.map((row) => row.id));
      for (let attempt = 0; !buttons()?.length && attempt < 200; attempt++) await Bun.sleep(25);
      expect(buttons()).toEqual(["new-session", "switch-session"]);
    } finally {
      for (const subscription of subscriptions) {
        if (typeof subscription === "function") subscription();
        else subscription?.dispose();
      }
    }
  } finally {
    provider.dispose();
    module.dispose();
  }
}, 15_000);

test("legacy session opening keeps the active extension page and uses its Side placement", async () => {
  const { registerSessionProvider } = await import("./session-provider.fixture");
  const wb = createWorkbench();
  wb.registerModule(createSessionsModule());
  const source = {
    sessions: { get: async () => ({ id: "saved", title: "Saved", status: "completed" }) as never },
  };
  let provider = registerSessionProvider(wb, source);
  const errors = spyOn(console, "error").mockImplementation(() => {});
  try {
    wb.pageLocations.setProject("project-1");
    wb.modes.registerMode({ id: "notes", panels: ["main", "side"], activate() {} });
    wb.views.registerView({ id: "notes", title: "Notes", body: { kind: "react", render: () => null } });
    const page = { kind: "page" as const, extensionId: "notes", id: "notes" };
    wb.pages.registerPage({
      id: "notes",
      ref: page,
      modeId: "notes",
      path: "notes",
      main: {
        kind: "view",
        view: { kind: "view", id: "notes" },
        cardinality: "one",
      },
      slots: [],
    });
    await wb.navigation.openTarget({ kind: "page", page });
    const main = wb.layout.getActivePanel("main");
    await wb.commands.executeCommand(dashboardCommandIds.openSessionPanel, {
      resource: { type: "session", extensionId: "pstdio", id: "saved", projectId: "project-1" },
    });
    expect(wb.modes.getActiveModeId()).toBe("notes");
    expect(wb.layout.getActivePanel("main")).toEqual(main);
    expect(wb.layout.listPanelInstances("side").map((panel) => panel.resource?.id)).toContain("saved");
    provider.dispose();
    expect(errors.mock.calls).toEqual([]);
    provider = registerSessionProvider(wb, source);
    await wb.commands.executeCommand(dashboardCommandIds.openSessionPanel, {
      resource: { type: "session", extensionId: "pstdio", id: "saved", projectId: "project-1" },
    });
    expect(wb.layout.listPanelInstances("side").filter((panel) => panel.resource?.id === "saved")).toHaveLength(1);
    expect(wb.modes.getActiveModeId()).toBe("notes");
    expect(wb.layout.getActivePanel("main")).toEqual(main);
  } finally {
    provider.dispose();
    await wb.dispose();
    errors.mockRestore();
  }
});
