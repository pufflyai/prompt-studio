import { afterEach, expect, test } from "bun:test";
import { contributionRefId, sessionBrowser } from "@pstdio/sdk/extensions";
import { createHomeModule, dashboardHomePage } from "@/home-page.fixture";
import { dashboardCommandIds } from "@/shared/app/commands";
import { selectDashboardProject } from "@/shared/app/project-context";
import { createDashboardSessionResource } from "@/shared/app/resources";
import { navigateDashboardPage, openSessionsPage } from "@/shared/workbench/page-navigation";
import { createWorkbench } from "@/workbench/public/index";
import { createWorkspacesModule } from "../workspaces/module";
import { createSessionsModule } from "./module";
import { registerSessionProvider } from "./session-provider.fixture";

let workbench: ReturnType<typeof createWorkbench> | undefined;
afterEach(async () => {
  const current = workbench;
  workbench = undefined;
  await current?.dispose();
});

const fixture = () => {
  const w = createWorkbench({ defaultPage: dashboardHomePage });
  workbench = w;
  w.registerModule(createWorkspacesModule());
  w.registerModule(createHomeModule());
  w.registerModule(createSessionsModule());
  registerSessionProvider(w);
  selectDashboardProject(w, { id: "project-1", name: "Project" });
  return w;
};

test("Home uses tabs while Sessions owns tabless Main content and independent viewer tabs", () => {
  const w = fixture();
  navigateDashboardPage(w, { page: dashboardHomePage });
  expect(w.pages.getContent()).toBeUndefined();
  expect(w.layout.getActivePanel("main")?.viewId).toBe("test.home");
  expect(w.shell.getPanelPolicy("main").showHeader).toBe(true);
  openSessionsPage(w);
  expect(w.pages.getContent()?.viewId).toBe(contributionRefId(sessionBrowser.views.conversation));
  expect(w.layout.listPanelInstances("main")).toEqual([]);
  expect(w.composition.panelsFor("main").addable).toEqual([]);
  expect(
    w.composition
      .panelsFor("side")
      .addable.some((entry) => entry.contribution.rendererId === contributionRefId(sessionBrowser.views.conversation)),
  ).toBe(true);
});

test("session page navigation reclaims its matching Side viewer into Main", async () => {
  const w = fixture();
  const session = (id: string) => createDashboardSessionResource(id, id, "project-1");
  openSessionsPage(w, session("main"));
  openSessionsPage(w, session("next"));
  expect(w.pages.getContent()?.resource?.id).toBe("next");
  expect(w.layout.listPanelInstances("main")).toEqual([]);
  await w.navigation.openPanel({ panel: sessionBrowser.panels.conversation, resource: session("side"), open: "pin" });
  openSessionsPage(w, session("side"));
  expect(w.layout.listPanelInstances("side")).toEqual([]);
  expect(w.pages.getContent()?.resource?.id).toBe("side");
  expect(w.pages.store.getState().location?.resource?.id).toBe("side");
});

test("Go to sessions keeps Home and the pinned conversation when opening the list", async () => {
  const w = fixture();
  const resource = createDashboardSessionResource("session-x", "Session X", "project-1");
  openSessionsPage(w, resource);
  navigateDashboardPage(w, { page: dashboardHomePage });
  await w.navigation.openPanel({ panel: sessionBrowser.panels.conversation, resource, open: "pin" });
  await w.commands.executeCommand(dashboardCommandIds.openSessions);
  expect(w.layout.getActivePanel("main")?.viewId).toBe("test.home");
  expect(w.layout.getActivePanel("side")?.viewId).toBe(contributionRefId(sessionBrowser.views.list));
  expect(w.layout.listPanelInstances("side").some((panel) => panel.resource?.id === "session-x")).toBe(true);
});
