import { afterEach, expect, test } from "bun:test";
import { contributionRefId, sessionBrowser } from "@pstdio/sdk/extensions";
import { dashboardCommandIds } from "@/shared/app/commands";
import { selectDashboardProject } from "@/shared/app/project-context";
import { createDashboardResource } from "@/shared/app/resources";
import { openSessionsPage } from "@/workbench/navigation/page-navigation";
import { openWorkspaceFixture, registerWorkspaceProviderViews } from "@/workspaces-provider.test-support";
import { createWorkbench } from "../../../workbench/model";
import { createWorkspacesModule } from "../../workspaces/module";
import { createSessionsModule } from "../module";
import { registerSessionProvider } from "../session-provider.fixture";
import { openDashboardSidePanel } from "./open-side-panel";

let fixture: ReturnType<typeof createWorkbench> | undefined;
afterEach(async () => {
  const current = fixture;
  fixture = undefined;
  await current?.dispose();
});

const createFixture = (input: Parameters<typeof createWorkbench>[0]) => {
  fixture = createWorkbench(input);
  return fixture;
};

test("opens an empty chat panel with a workspace session draft and reuses it on reopen", async () => {
  const workbench = createFixture({ initialSidePanelMode: "closed" });
  registerWorkspaceProviderViews(workbench);
  workbench.registerModule(createWorkspacesModule());
  workbench.registerModule(createSessionsModule());
  registerSessionProvider(workbench);
  selectDashboardProject(workbench, { id: "project-1", name: "Project" });
  const workspace = createDashboardResource("workspace", "workspace-1", "Workspace", "GitBranch", "project-1");
  openWorkspaceFixture(workbench, workspace);
  const location = workbench.pages.store.getState().location;
  expect(workbench.layout.listPanelInstances("side")).toHaveLength(0);

  await openDashboardSidePanel(workbench);
  const panels = workbench.layout.listPanelInstances("side");
  expect(panels).toHaveLength(1);
  expect(panels[0]).toMatchObject({
    viewId: contributionRefId(sessionBrowser.views.conversation),
    resource: { type: "session-draft", metadata: { workspaceId: "workspace-1" } },
  });
  expect(workbench.sidePanel.getMode()).toBe("floating");
  expect(workbench.pages.store.getState().location).toEqual(location);

  workbench.sidePanel.setMode("closed");
  await openDashboardSidePanel(workbench);
  expect(workbench.layout.listPanelInstances("side")).toEqual(panels);
  expect(workbench.sidePanel.getMode()).toBe("floating");
  expect(workbench.pages.store.getState().location).toEqual(location);
});

test("opens the session draft in the Side Panel while a session page is open", async () => {
  const workbench = createFixture({ initialSidePanelMode: "closed" });
  registerWorkspaceProviderViews(workbench);
  workbench.registerModule(createWorkspacesModule());
  workbench.registerModule(createSessionsModule());
  registerSessionProvider(workbench);
  selectDashboardProject(workbench, { id: "project-1", name: "Project" });
  openSessionsPage(
    workbench,
    createDashboardResource("session", "session-1", "Session", "message-circle", "project-1"),
  );
  const location = workbench.pages.store.getState().location;

  await openDashboardSidePanel(workbench);
  expect(workbench.layout.listPanelInstances("side")).toEqual([
    expect.objectContaining({
      viewId: contributionRefId(sessionBrowser.views.conversation),
      resource: expect.objectContaining({ type: "session-draft" }),
    }),
  ]);
  expect(workbench.pages.store.getState().location).toEqual(location);
});

test("opens a session beside an extension page and keeps each mode's sessions separate", async () => {
  const workbench = createFixture({ initialSidePanelMode: "closed" });
  registerWorkspaceProviderViews(workbench);
  workbench.registerModule(createWorkspacesModule());
  workbench.registerModule(createSessionsModule());
  registerSessionProvider(workbench);
  selectDashboardProject(workbench, { id: "project-1", name: "Project" });
  workbench.pageLocations.setProject("project-1");
  workbench.modes.registerMode({ id: "notes", panels: ["main", "side"], activate() {} });
  workbench.views.registerView({ id: "notes", title: "Notes", body: { kind: "react", render: () => null } });
  const page = { kind: "page", extensionId: "notes", id: "notes" } as const;
  workbench.pages.registerPage({
    id: "notes",
    ref: page,
    modeId: "notes",
    path: "notes",
    main: { kind: "view", view: { kind: "view", id: "notes" }, cardinality: "one" },
    slots: [],
  });
  await workbench.navigation.openTarget({ kind: "page", page });
  const location = workbench.pages.store.getState().location;
  expect(workbench.modes.getActiveModeId()).toBe("notes");
  await openDashboardSidePanel(workbench);
  const notesSession = workbench.layout.listPanelInstances("side")[0];
  expect(notesSession).toMatchObject({
    viewId: contributionRefId(sessionBrowser.views.conversation),
    resource: { type: "session-draft" },
  });
  expect(workbench.pages.store.getState().location).toEqual(location);
  expect(workbench.sidePanel.getMode()).toBe("floating");
  openWorkspaceFixture(workbench);
  expect(workbench.layout.listPanelInstances("side")).toHaveLength(0);
  await openDashboardSidePanel(workbench);
  expect(workbench.layout.listPanelInstances("side")[0].resource?.id).not.toBe(notesSession.resource?.id);
  await workbench.navigation.openTarget({ kind: "page", page });
  expect(workbench.layout.listPanelInstances("side")[0].resource?.id).toBe(notesSession.resource?.id);
});

test("opens a session tab alongside an extension reader", async () => {
  const workbench = createFixture({ initialSidePanelMode: "attached" });
  registerWorkspaceProviderViews(workbench);
  workbench.registerModule(createWorkspacesModule());
  workbench.registerModule(createSessionsModule());
  registerSessionProvider(workbench);
  selectDashboardProject(workbench, { id: "project-1", name: "Project" });
  openWorkspaceFixture(workbench);
  workbench.views.registerView({ id: "reader", title: "Message", body: { kind: "react", render: () => null } });
  workbench.shellPlacements.registerPlacement({
    id: "reader",
    region: "side",
    item: { kind: "view", view: { kind: "view", id: "reader" }, presence: "open" },
  });
  const reader = workbench.layout.listPanelInstances("side")[0];
  await openDashboardSidePanel(workbench);
  expect(workbench.layout.listPanelInstances("side")).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ viewId: "reader", instanceId: reader.instanceId }),
      expect.objectContaining({ viewId: contributionRefId(sessionBrowser.views.conversation) }),
    ]),
  );
  const session = workbench.layout.getActivePanel("side");
  expect(session?.viewId).toBe(contributionRefId(sessionBrowser.views.conversation));
  await openDashboardSidePanel(workbench);
  expect(workbench.layout.listPanelInstances("side")).toHaveLength(2);
});

test("reopens the active session when several session tabs exist", async () => {
  const workbench = createFixture({ initialSidePanelMode: "closed" });
  registerWorkspaceProviderViews(workbench);
  workbench.registerModule(createWorkspacesModule());
  workbench.registerModule(createSessionsModule());
  registerSessionProvider(workbench);
  selectDashboardProject(workbench, { id: "project-1", name: "Project" });
  openWorkspaceFixture(workbench);
  for (let index = 0; index < 2; index++) {
    await workbench.commands.executeCommand(
      dashboardCommandIds.createSession,
      { sidePanel: true },
      { source: "panel-add", region: "side" },
    );
  }
  const session = workbench.layout.getActivePanel("side");
  workbench.sidePanel.setMode("closed");
  await openDashboardSidePanel(workbench);
  expect(workbench.layout.getActivePanel("side")?.instanceId).toBe(session?.instanceId);
});

test("a Side Panel requested while the project loads opens its session once the project mode starts", async () => {
  const workbench = createFixture({ initialSidePanelMode: "closed" });
  registerWorkspaceProviderViews(workbench);
  workbench.registerModule(createWorkspacesModule());
  workbench.registerModule(createSessionsModule());
  registerSessionProvider(workbench);
  // A saved project waits for its synced rows before the project mode starts.
  expect(workbench.modes.getActiveModeId()).toBeUndefined();

  const opened = openDashboardSidePanel(workbench);
  expect(workbench.layout.listPanelInstances("side")).toHaveLength(0);

  selectDashboardProject(workbench, { id: "project-1", name: "Project" });
  openWorkspaceFixture(workbench);
  await opened;
  expect(workbench.sidePanel.getMode()).toBe("floating");
  expect(workbench.layout.listPanelInstances("side")).toEqual([
    expect.objectContaining({ viewId: contributionRefId(sessionBrowser.views.conversation) }),
  ]);
});

test("reopens the provider session after resource navigation clears an instance view override", async () => {
  const workbench = createFixture({ initialSidePanelMode: "closed" });
  registerWorkspaceProviderViews(workbench);
  workbench.registerModule(createWorkspacesModule());
  workbench.registerModule(createSessionsModule());
  registerSessionProvider(workbench);
  selectDashboardProject(workbench, { id: "project-1", name: "Project" });
  openWorkspaceFixture(workbench);
  await openDashboardSidePanel(workbench);
  const draft = workbench.layout.getActivePanel("side")!;
  const resource = createDashboardResource(
    "session",
    "session-1",
    "Retained conversation",
    "MessageCircle",
    "project-1",
  );
  // Public resource replacement removes the instance override; its registered renderer remains canonical.
  workbench.layout.updatePanel(draft.instanceId, { resource });
  const session = workbench.layout.getActivePanel("side")!;
  expect(session.viewId).toBeUndefined();
  expect(workbench.layout.getPanel(session.panelId)?.rendererId).toBe(
    contributionRefId(sessionBrowser.views.conversation),
  );
  const location = workbench.pages.store.getState().location;
  workbench.sidePanel.setMode("closed");
  await openDashboardSidePanel(workbench);
  expect(workbench.layout.listPanelInstances("side")).toEqual([session]);
  expect(workbench.layout.getActivePanel("side")?.resource).toEqual(resource);
  expect(workbench.pages.store.getState().location).toEqual(location);
});

test("an explicit reader override does not reuse its registered session renderer", async () => {
  const workbench = createFixture({ initialSidePanelMode: "closed" });
  registerWorkspaceProviderViews(workbench);
  workbench.registerModule(createWorkspacesModule());
  workbench.registerModule(createSessionsModule());
  registerSessionProvider(workbench);
  selectDashboardProject(workbench, { id: "project-1", name: "Project" });
  openWorkspaceFixture(workbench);
  await openDashboardSidePanel(workbench);
  const session = workbench.layout.getActivePanel("side")!;
  workbench.views.registerView({ id: "reader", title: "Reader", body: { kind: "react", render: () => null } });
  workbench.layout.updatePanel(session.instanceId, { viewId: "reader" });
  expect(workbench.layout.getActivePanel("side")?.viewId).toBe("reader");
  workbench.sidePanel.setMode("closed");
  await openDashboardSidePanel(workbench);
  expect(workbench.layout.listPanelInstances("side")).toHaveLength(2);
  expect(workbench.layout.getActivePanel("side")?.instanceId).not.toBe(session.instanceId);
});

test("the bubble opens a generic Side shell when Sessions is absent", async () => {
  const workbench = createFixture({ initialSidePanelMode: "closed" });
  registerWorkspaceProviderViews(workbench);
  workbench.registerModule(createWorkspacesModule());
  workbench.registerModule(createSessionsModule());
  selectDashboardProject(workbench, { id: "project-1", name: "Project" });
  openWorkspaceFixture(workbench);
  const location = workbench.pages.store.getState().location;
  await openDashboardSidePanel(workbench);
  expect(workbench.sidePanel.getMode()).toBe("floating");
  expect(workbench.layout.listPanelInstances("side")).toEqual([]);
  expect(workbench.pages.store.getState().location).toEqual(location);
  workbench.sidePanel.setMode("closed");
  workbench.views.registerView({ id: "reader", title: "Reader", body: { kind: "react", render: () => null } });
  workbench.shellPlacements.registerPlacement({
    id: "reader",
    region: "side",
    item: { kind: "view", view: { kind: "view", id: "reader" }, presence: "open" },
  });
  const reader = workbench.layout.getActivePanel("side");
  await openDashboardSidePanel(workbench);
  expect(workbench.sidePanel.getMode()).toBe("floating");
  expect(workbench.layout.getActivePanel("side")?.instanceId).toBe(reader?.instanceId);
  expect(workbench.layout.listPanelInstances("side")).toHaveLength(1);
});
