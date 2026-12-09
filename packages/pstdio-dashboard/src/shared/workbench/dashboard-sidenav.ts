import { subscribeSessionListData } from "@/modules/sessions/data/session-data-subscription";
import { getDashboardSelectedProjectId, subscribeDashboardSelectedProject } from "@/shared/app/project-context";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import {
  getDashboardExtensionsRegisteredProjectId,
  subscribeDashboardExtensionsRegisteredProject,
} from "@/shared/extensions/extension-readiness";
import { createLevelNavigation, type WorkbenchModuleContext } from "@/workbench/public/index";

const sectionDefaults = new WeakMap<WorkbenchModuleContext, Set<string>>();

// Mode and page contributions share one host navigation view.
export const updateDashboardSidenav = (
  ctx: WorkbenchModuleContext,
  options: {
    selectedNode?: string | null;
  } = {},
) => {
  if (!ctx.views.getView(dashboardWidgetIds.dashboardSidenav)) return;
  const navigation = createLevelNavigation(ctx);
  const stateScope = navigation.getStateScope();
  if ("selectedNode" in options) {
    ctx.treeViews.setSelectedNode(dashboardWidgetIds.dashboardSidenav, options.selectedNode ?? undefined, stateScope);
  }
  let defaults = sectionDefaults.get(ctx);
  if (!defaults) {
    defaults = new Set();
    sectionDefaults.set(ctx, defaults);
  }
  for (const sectionId of navigation.getDefaultExpandedSectionIds()) {
    const key = JSON.stringify([stateScope, sectionId]);
    if (stateScope && defaults.has(key)) continue;
    defaults.add(key);
    ctx.treeViews.setSectionExpanded(dashboardWidgetIds.dashboardSidenav, sectionId, true, stateScope);
  }
  ctx.views.refreshView(dashboardWidgetIds.dashboardSidenav);
};
// Selecting a node is best-effort: routes call this before the sidenav widget is guaranteed to
// exist (e.g. in unit tests that register a single module), so it no-ops when it is absent.
export const setDashboardSidenavSelection = (ctx: WorkbenchModuleContext, nodeId: string | undefined) => {
  if (!ctx.views.getView(dashboardWidgetIds.dashboardSidenav)) return;
  ctx.treeViews.setSelectedNode(
    dashboardWidgetIds.dashboardSidenav,
    nodeId,
    createLevelNavigation(ctx).getStateScope(),
  );
};
export const DASHBOARD_SIDENAV_REGION_SIZE = { defaultPx: 250, minPx: 200, maxPx: 360 };
const registerSidenavWidget = (ctx: WorkbenchModuleContext) => {
  const navigation = createLevelNavigation(ctx);
  ctx.views.registerView(
    {
      id: dashboardWidgetIds.dashboardSidenav,
      title: "Sidenav",
      body: {
        kind: "tree",
        getReadKey: () => navigation.getReadKey(),
        getGroupScope: navigation.getGroupScope,
        getStructure: () => navigation.getStructure("content"),
        getHeaderStructure: () => navigation.getStructure("header"),
        getFooterStructure: () => navigation.getStructure("footer"),
        canMove: ({ source, destination }) => source.moveScope === destination.moveScope,
        getHeader: (context) => navigation.getSections("header", context.signal, context.onProgress),
        getBody: (context) => navigation.getSections("content", context.signal, context.onProgress),
        getFooter: (context) => navigation.getSections("footer", context.signal, context.onProgress),
        getChildren: (node, context) => ctx.navigationTrees.getChildren(node, context),
        moveNode: (source, target, context) => ctx.navigationTrees.moveNode(source, target, context),
      },
    },
    { priority: 80 },
  );
  ctx.shellPlacements.registerPlacement({
    id: "dashboard.sidenav",
    item: {
      kind: "view",
      presence: "fixed",
      view: { kind: "view", id: dashboardWidgetIds.dashboardSidenav },
    },
    region: "sidenav",
  });
};
// Explicit mode chrome replaces or hides the host navigation at the region boundary.
export const registerDashboardSidenav = (ctx: WorkbenchModuleContext) => {
  registerSidenavWidget(ctx);
  const appliedNodeDefaults = new Set<string>();
  const syncSidenavForActiveMode = () => {
    if (!ctx.modes.getActiveModeId()) return;
    const navigation = createLevelNavigation(ctx);
    const stateScope = navigation.getStateScope();
    for (const nodeId of navigation.getDefaultExpandedNodeIds()) {
      const key = JSON.stringify([stateScope, nodeId]);
      if (appliedNodeDefaults.has(key)) continue;
      appliedNodeDefaults.add(key);
      ctx.treeViews.setNodeExpanded(dashboardWidgetIds.dashboardSidenav, nodeId, true, stateScope);
    }
    updateDashboardSidenav(ctx);
  };
  const refresh = () => {
    if (ctx.views.getView(dashboardWidgetIds.dashboardSidenav))
      ctx.views.refreshView(dashboardWidgetIds.dashboardSidenav);
  };
  // Extensions contribute most navigation entries. Until the selected project's contributions
  // are registered, show the tree skeleton instead of a partial list that fills in later.
  const syncLoading = () => {
    if (!ctx.views.getView(dashboardWidgetIds.dashboardSidenav)) return;
    const projectId = getDashboardSelectedProjectId(ctx);
    ctx.treeViews.setLoading(
      dashboardWidgetIds.dashboardSidenav,
      Boolean(projectId) && getDashboardExtensionsRegisteredProjectId(ctx) !== projectId,
    );
  };
  const navigation = createLevelNavigation(ctx);
  const readScope = () =>
    JSON.stringify([ctx.pages.store.getState().projectId, ctx.modes.getActiveModeId(), navigation.getReadKey()]);
  let scope = readScope();
  const syncNavigation = () => {
    const next = readScope();
    if (next === scope) return;
    scope = next;
    syncSidenavForActiveMode();
  };
  // Location and primary-resource updates can describe the same selection. Only changes
  // to a contribution's declared data scope need another read; data events refresh below.
  const modeSubscription = ctx.modes.onDidChangeActive(syncNavigation);
  const primaryResourceSubscription = ctx.onDidChangePrimaryResource(syncNavigation);
  const pageSubscription = ctx.pages.store.subscribeSelector((state) => state.location, syncNavigation);
  const levelSubscription = ctx.pages.store.subscribeSelector((state) => state.navigationLocation, syncNavigation);
  const unsubscribeDashboardData = subscribeSessionListData(refresh);
  const unsubscribeProject = subscribeDashboardSelectedProject(ctx, () => {
    syncLoading();
    refresh();
  });
  const unsubscribeRegistration = subscribeDashboardExtensionsRegisteredProject(ctx, syncLoading);
  const navigationContributionSubscription = ctx.navigationTrees.onDidChange(() => {
    scope = readScope();
    syncSidenavForActiveMode();
  });
  syncSidenavForActiveMode();
  syncLoading();
  return {
    dispose: () => {
      modeSubscription.dispose();
      primaryResourceSubscription.dispose();
      pageSubscription();
      levelSubscription();
      unsubscribeDashboardData();
      unsubscribeProject();
      unsubscribeRegistration();
      navigationContributionSubscription.dispose();
    },
  };
};
