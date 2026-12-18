import { expect, test } from "bun:test";
import { createWorkbench } from "../../model";
import { createStatusBarContextReader } from "./status-bar-context";

test("status context follows the current project page and resource", () => {
  const core = createWorkbench();
  const sessions = { kind: "page" as const, id: "conversation", extensionId: "acme.sessions" };
  const home = { kind: "page" as const, id: "home", extensionId: "acme.home" };
  core.modes.registerMode({ id: "project", activate: () => undefined });
  core.resources.registerKind({ kind: "session", label: "Session", extensionId: "pstdio" });
  for (const page of [home, sessions]) {
    core.views.registerView({ id: page.id, title: page.id, body: { kind: "react", render: () => null } });
    core.pages.registerPage({
      id: page.id,
      ref: page,
      path: page.id,
      modeId: "project",
      ...(page === sessions
        ? { parentId: home.id, resource: { kinds: [{ kind: "resource-kind", id: "session", extensionId: "pstdio" }] } }
        : {}),
      main: { kind: "view", view: { kind: "view", id: page.id }, cardinality: "one" },
      slots: [],
    });
  }
  core.pageLocations.setProject("p1");
  const readStatusBarContext = createStatusBarContextReader(core);
  const resource = {
    id: "session-1",
    type: "session",
    extensionId: "pstdio",
    projectId: "p1",
    metadata: { private: true },
  };
  core.pageLocations.navigate({ kind: "page", page: sessions, resource });
  expect(readStatusBarContext()).toMatchObject({
    page: { page: sessions, resource: { id: "session-1", type: "session" } },
    activeView: { viewId: sessions.id, resource: { id: "session-1", type: "session" } },
  });
  expect(readStatusBarContext()?.activeView?.resource).not.toHaveProperty("metadata");

  core.pageLocations.navigate({ kind: "page", page: home });
  expect(readStatusBarContext()).toMatchObject({ page: { page: home }, activeView: { viewId: home.id } });
  expect(readStatusBarContext()?.activeView?.resource).toBeUndefined();
});

test("status context follows selected tabs in Side while keeping the routed Main page", () => {
  const core = createWorkbench();
  const page = { kind: "page" as const, id: "home", extensionId: "acme" };
  const kind = { kind: "resource-kind" as const, id: "session", extensionId: "pstdio" };
  core.resources.registerKind({ kind: "session", label: "Session", extensionId: "pstdio" });
  core.modes.registerMode({ id: "project", activate: () => undefined });
  const view = { kind: "view" as const, id: "conversation" };
  core.views.registerView({ id: view.id, title: "Conversation", body: { kind: "react", render: () => null } });
  core.pages.registerPage({
    id: page.id,
    ref: page,
    modeId: "project",
    path: "home",
    main: { kind: "view", view, cardinality: "one" },
    slots: [],
  });
  core.shellPlacements.registerPlacement({
    id: "sessions",
    region: "side",
    item: { kind: "binding", binding: { view, kinds: [kind], cardinality: "many" } },
  });
  core.pageLocations.setProject("p1");
  core.pageLocations.navigate({ kind: "page", page });
  const readStatusBarContext = createStatusBarContextReader(core);
  for (const id of ["one", "two"]) {
    core.shellPlacements.openPlacement({
      placementId: "sessions",
      resource: { id, type: "session", extensionId: "pstdio", projectId: "p1" },
      open: "pin",
    });
  }
  core.shell.setRegionOpen("side", true);
  core.focus.setActiveRegion("side");
  const tabs = core.layout.listPanelInstances("side");
  for (const tab of tabs) {
    core.layout.activatePanel(tab.instanceId);
    expect(readStatusBarContext()).toMatchObject({
      page: { page },
      activeView: { region: "side", instanceId: tab.instanceId, resource: { id: tab.resource?.id } },
    });
  }
  core.focus.setActiveRegion("main");
  expect(readStatusBarContext()?.activeView?.region).toBe("main");

  // Opening a status-bar popover focuses the status region; the widget keeps the view the person was working in.
  core.focus.setActiveRegion("status");
  expect(readStatusBarContext()?.activeView).toMatchObject({ region: "main", viewId: view.id });

  core.focus.setActiveRegion("side");
  expect(readStatusBarContext()?.activeView?.region).toBe("side");
  core.focus.setActiveRegion("status");
  expect(readStatusBarContext()?.activeView?.region).toBe("side");

  core.shell.setRegionOpen("side", false);
  expect(readStatusBarContext()?.activeView?.region).toBe("main");
});
