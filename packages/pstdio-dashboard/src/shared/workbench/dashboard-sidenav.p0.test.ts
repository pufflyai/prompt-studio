import { describe, expect, spyOn, test } from "bun:test";
import { resourceKey } from "@pstdio/sdk/extensions";
import { selectDashboardProject } from "@/shared/app/project-context";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import { setDashboardExtensionsRegisteredProject } from "@/shared/extensions/extension-readiness";
import { createLevelNavigation, createWorkbench, type WorkbenchCore } from "@/workbench/public/index";
import { registerDashboardSidenav, updateDashboardSidenav } from "./dashboard-sidenav";
import { treeViewBody, treeViewSections } from "./workbench-view-test-helpers";

const registerModePage = (workbench: WorkbenchCore, modeId: string, pageId: string, resourceKind?: string) => {
  const viewId = `test.${pageId}.view`;
  const page = { extensionId: "test", kind: "page" as const, id: pageId };
  workbench.views.registerView({
    id: viewId,
    title: pageId,
    body: { kind: "react", render: () => null },
  });
  workbench.pages.registerPage({
    id: `test.page.${pageId}`,
    ref: page,
    title: pageId,
    path: pageId,
    modeId,
    ...(resourceKind
      ? {
          resource: { kinds: [{ kind: "resource-kind" as const, id: resourceKind }] },
        }
      : {}),
    main: { kind: "panels", empty: { kind: "view", id: viewId } },
    slots: [],
  });
  return page;
};
describe("registerDashboardSidenav", () => {
  test("keeps the navigation loading until the selected project's extension entries are registered", () => {
    const workbench = createWorkbench();
    registerDashboardSidenav(workbench);
    const loading = () => workbench.treeViews.getTreeState(dashboardWidgetIds.dashboardSidenav).loading;

    selectDashboardProject(workbench, { id: "project-1", name: "One" });
    expect(loading()).toBe(true);
    setDashboardExtensionsRegisteredProject(workbench, "project-1");
    expect(loading()).toBe(false);

    selectDashboardProject(workbench, { id: "project-2", name: "Two" });
    expect(loading()).toBe(true);
  });
  test("supplies the same host navigation in every mode that retains host chrome", () => {
    const workbench = createWorkbench();
    const modes = ["project", "acme.notes.mode.review"];
    const pages = modes.map((modeId) => {
      workbench.modes.registerMode({ id: modeId, activate: () => undefined });
      return registerModePage(workbench, modeId, modeId);
    });
    registerDashboardSidenav(workbench);
    workbench.pageLocations.setProject("project-1");
    for (const page of pages) {
      workbench.pageLocations.navigate({ kind: "page", page });
      expect(workbench.layout.getLayout().regions.sidenav.widgets).toEqual([
        expect.objectContaining({
          viewId: dashboardWidgetIds.dashboardSidenav,
          placementIdentity: {
            kind: "shell",
            placementId: "dashboard.sidenav",
            instanceKey: "default",
          },
        }),
      ]);
    }
  });
  test("applies provider node defaults once using their scoped navigation IDs", () => {
    const workbench = createWorkbench();
    workbench.modes.registerMode({ id: "project", activate: () => undefined });
    const page = registerModePage(workbench, "project", "workspace");
    registerDashboardSidenav(workbench);
    workbench.pageLocations.setProject("project-1");
    workbench.pageLocations.navigate({ kind: "page", page });
    workbench.views.registerView({
      id: "provider.sessions",
      title: "Sessions",
      body: {
        kind: "tree",
        defaultExpandedNodeIds: ["sessions"],
        getBody: () => [{ id: "group", nodes: [{ id: "sessions", label: "Sessions", collapsible: true }] }],
        getChildren: () => [],
      },
    });
    workbench.navigationTrees.registerContribution({
      id: "provider.tree",
      idScope: "provider.tree",
      owner: { kind: "page", id: "test.page.workspace", extensionId: "test" },
      sourceExtensionId: "provider",
      declarationIndex: 0,
      viewId: "provider.sessions",
    });
    expect(
      workbench.treeViews.getTreeState(
        dashboardWidgetIds.dashboardSidenav,
        createLevelNavigation(workbench).getStateScope(),
      ).expandedNodeIds,
    ).toEqual(["provider.tree:sessions"]);
    workbench.treeViews.setNodeExpanded(
      dashboardWidgetIds.dashboardSidenav,
      "provider.tree:sessions",
      false,
      createLevelNavigation(workbench).getStateScope(),
    );
    workbench.views.refreshView("provider.sessions");
    expect(
      workbench.treeViews.getTreeState(
        dashboardWidgetIds.dashboardSidenav,
        createLevelNavigation(workbench).getStateScope(),
      ).expandedNodeIds,
    ).toEqual([]);
  });
  test("applies section defaults from contributions registered after the sidenav", () => {
    const workbench = createWorkbench();
    workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
    const page = registerModePage(workbench, "project", "late-sections");
    registerDashboardSidenav(workbench);
    workbench.pageLocations.setProject("project-1");
    workbench.pageLocations.navigate({ kind: "page", page });
    workbench.navigationTrees.registerContribution({
      id: "test.late-sections",
      owner: { kind: "mode", id: "project", extensionId: "pstdio" },
      sourceExtensionId: "pstdio",
      declarationIndex: 0,
      defaultExpandedSectionIds: ["files", "sessions"],
      getSections: () => [],
    });
    const expanded = () => workbench.treeViews.getTreeState(dashboardWidgetIds.dashboardSidenav).expandedSectionIds;
    expect(expanded()).toEqual(["files", "sessions"]);
    workbench.treeViews.setSectionExpanded(dashboardWidgetIds.dashboardSidenav, "files", false);
    updateDashboardSidenav(workbench);
    expect(expanded()).toEqual(["sessions"]);
  });
  test("applies page navigation defaults when the page becomes active", async () => {
    const workbench = createWorkbench();
    const pageRef = { extensionId: "test", kind: "page" as const, id: "ticket" };
    workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
    workbench.views.registerView({
      id: "ticket",
      title: "Ticket",
      body: { kind: "react", render: () => null },
    });
    workbench.pages.registerPage({
      id: "test.page.ticket",
      ref: pageRef,
      title: "Ticket",
      path: "ticket",
      modeId: "project",
      main: {
        kind: "view",
        view: {
          kind: "view",
          id: "ticket",
        },
        cardinality: "one",
      },
      slots: [],
    });
    workbench.navigationTrees.registerContribution({
      id: "test.ticket-files",
      owner: { kind: "page", id: "test.page.ticket", extensionId: "test" },
      sourceExtensionId: "test",
      declarationIndex: 0,
      defaultExpandedSectionIds: ["files"],
      getSections: () => [{ id: "files", label: "Files", nodes: [] }],
    });
    registerDashboardSidenav(workbench);
    workbench.pageLocations.setProject("project-1");
    await workbench.navigation.openTarget({ kind: "page", page: pageRef });
    expect(
      workbench.treeViews.getTreeState(
        dashboardWidgetIds.dashboardSidenav,
        createLevelNavigation(workbench).getStateScope(),
      ).expandedSectionIds,
    ).toContain("files");
    workbench.treeViews.setSectionExpanded(
      dashboardWidgetIds.dashboardSidenav,
      "files",
      false,
      createLevelNavigation(workbench).getStateScope(),
    );
    updateDashboardSidenav(workbench);
    expect(
      workbench.treeViews.getTreeState(
        dashboardWidgetIds.dashboardSidenav,
        createLevelNavigation(workbench).getStateScope(),
      ).expandedSectionIds,
    ).not.toContain("files");
  });
  test("reads mode sections without a concrete resource and passes one when selected", async () => {
    const workbench = createWorkbench();
    const resourceReads: Array<string | undefined> = [];
    workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
    const home = registerModePage(workbench, "project", "resources");
    const page = registerModePage(workbench, "project", "workspace", "workspace");
    workbench.navigationTrees.registerContribution({
      id: "test.resource-sections",
      owner: { kind: "mode", id: "project", extensionId: "pstdio" },
      sourceExtensionId: "pstdio",
      declarationIndex: 0,
      getSections: (input) => {
        resourceReads.push(resourceKey(input.resource));
        return [
          {
            id: "resource",
            nodes: [
              {
                id: resourceKey(input.resource) ?? "aggregate",
                label: input.resource?.label ?? "Aggregate",
              },
            ],
          },
        ];
      },
    });
    registerDashboardSidenav(workbench);
    workbench.pageLocations.setProject("project-1");
    workbench.pageLocations.navigate({ kind: "page", page: home });
    expect(await treeViewSections(workbench, dashboardWidgetIds.dashboardSidenav)).toMatchObject([
      { id: "resource", nodes: [{ id: "aggregate", label: "Aggregate" }] },
    ]);
    expect(resourceReads).toEqual([undefined]);
    const workspace = {
      type: "workspace",
      id: "workspace-1",
      label: "Workspace 1",
    };
    workbench.pageLocations.navigate({
      kind: "page",
      page,
      resource: { type: "workspace", id: "workspace-1", label: "Workspace 1" },
    });
    expect(await treeViewSections(workbench, dashboardWidgetIds.dashboardSidenav)).toMatchObject([
      { id: "resource", nodes: [{ id: resourceKey(workspace), label: workspace.label }] },
    ]);
    expect(resourceReads).toEqual([undefined, resourceKey(workspace)]);
    workbench.pageLocations.navigate({ kind: "page", page: home });
    expect(await treeViewSections(workbench, dashboardWidgetIds.dashboardSidenav)).toMatchObject([
      { id: "resource", nodes: [{ id: "aggregate", label: "Aggregate" }] },
    ]);
    expect(resourceReads).toEqual([undefined, resourceKey(workspace), undefined]);
  });
});

test("the project header preserves contribution order and retains unrelated entries when a contribution is removed", async () => {
  const core = createWorkbench();
  core.modes.registerMode({ id: "project", activate() {} });
  const page = registerModePage(core, "project", "home-order");
  const homeRef = { kind: "page" as const, extensionId: "example.welcome", id: "welcome" };
  core.pages.registerPage({
    id: "welcome",
    ref: homeRef,
    path: "home",
    modeId: "project",
    main: { kind: "panels" },
    slots: [],
  });
  registerDashboardSidenav(core);
  core.pageLocations.setProject("one");
  core.pageLocations.navigate({ kind: "page", page });
  const owner = { kind: "mode" as const, id: "project", extensionId: "pstdio" };
  const search = { id: "search", label: "Search" };
  core.navigationTrees.registerContribution({
    id: "search",
    owner,
    slot: "header",
    sourceExtensionId: "pstdio",
    declarationIndex: 0,
    getSections: () => [{ id: "navigation.header", nodes: [search] }],
  });
  const home = core.navigationTrees.registerContribution({
    id: "home",
    owner,
    slot: "header",
    sourceExtensionId: "example.welcome",
    declarationIndex: 0,
    getSections: () => [
      {
        id: "navigation.header",
        nodes: [
          {
            id: "home",
            label: "Home",
            target: { kind: "page", page: homeRef },
          },
        ],
      },
    ],
  });
  const body = treeViewBody(core, dashboardWidgetIds.dashboardSidenav);
  const header = () =>
    body.getHeader!({
      viewId: dashboardWidgetIds.dashboardSidenav,
      state: core.treeViews.getTreeState(
        dashboardWidgetIds.dashboardSidenav,
        createLevelNavigation(core).getStateScope(),
      ),
      refresh() {},
      setSelectedNode() {},
    });
  expect((await header()).flatMap((section) => section.nodes).map((node) => node.id)).toEqual(["search", "home"]);
  home.dispose();
  expect((await header()).flatMap((section) => section.nodes).map((node) => node.id)).toEqual(["search"]);
});

test("opening project-scoped notes keeps the sidebar data while dependent resources refresh", () => {
  const workbench = createWorkbench();
  workbench.modes.registerMode({ id: "project", activate() {} });
  const page = registerModePage(workbench, "project", "notes", "note");
  workbench.navigationTrees.registerContribution({
    id: "notes",
    owner: { kind: "mode", id: "project", extensionId: "pstdio" },
    sourceExtensionId: "notes",
    declarationIndex: 0,
    resolveResource: () => undefined,
    getSections: () => [{ id: "notes", nodes: [] }],
  });
  const registration = registerDashboardSidenav(workbench);
  workbench.pageLocations.setProject("project-1");
  const open = (id: string) => workbench.pageLocations.navigate({ kind: "page", page, resource: { type: "note", id } });
  open("first");
  const refresh = spyOn(workbench.views, "refreshView");
  try {
    open("second");
    expect(refresh).not.toHaveBeenCalled();
    workbench.views.registerView({
      id: "dependent",
      title: "Dependent",
      body: { kind: "tree", getBody: () => [], getChildren: () => [] },
    });
    workbench.navigationTrees.registerContribution({
      id: "dependent",
      owner: { kind: "mode", id: "project", extensionId: "pstdio" },
      sourceExtensionId: "dependent",
      declarationIndex: 1,
      viewId: "dependent",
    });
    expect(refresh).toHaveBeenCalledWith(dashboardWidgetIds.dashboardSidenav);
    refresh.mockClear();
    open("third");
    expect(refresh).toHaveBeenCalledWith(dashboardWidgetIds.dashboardSidenav);
    refresh.mockClear();
    workbench.views.refreshView("dependent");
    expect(refresh).toHaveBeenCalledWith(dashboardWidgetIds.dashboardSidenav);
  } finally {
    refresh.mockRestore();
    registration.dispose();
    workbench.dispose();
  }
});
