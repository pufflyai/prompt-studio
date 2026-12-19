import type {
  NavigationTreeSlot,
  ResourceRef,
  TreeViewSection,
  WorkbenchModuleContext,
} from "@/workbench/public/index";

const declarations: Record<NavigationTreeSlot, readonly string[]> = {
  header: ["dashboard.sidenav.search"],
  content: [
    "dashboard.notifications.sidenav-nav",
    "dashboard.start.project-nav",
    "dashboard.sessions.project-nav",
    "dashboard.workspaces.project-nav",
  ],
  footer: ["dashboard.help.footer", "dashboard.extensions.footer", "dashboard.settings.footer"],
};

const dashboardModes = ["project"] as const;

// Host sections render without headers, so the Sidenav customize menu names them here.
export const dashboardNavigationSections = {
  header: { id: "navigation.header", menuLabel: "Header" },
  root: { id: "navigation.root", menuLabel: "Navigation" },
  footer: { id: "navigation.footer", menuLabel: "Footer" },
} as const;

interface DashboardNavigationContribution {
  id: string;
  modes: readonly (typeof dashboardModes)[number][];
  slot?: NavigationTreeSlot;
  order?: number;
  defaultExpandedSectionIds?: string[];
  /** Host navigation reads project data unless it declares a resource dependency. */
  resolveResource?(input: { modeId: string; resource?: ResourceRef }): ResourceRef | undefined;
  getStructure?(): TreeViewSection[];
  getSections(
    ctx: WorkbenchModuleContext,
    input: { modeId: string; resource?: ResourceRef },
  ): Promise<TreeViewSection[]> | TreeViewSection[];
}

export const registerDashboardNavigationContribution = (
  ctx: WorkbenchModuleContext,
  contribution: DashboardNavigationContribution,
) => {
  const slot = contribution.slot ?? "content";
  const declarationIndex = declarations[slot].indexOf(contribution.id);
  const resolveResource = contribution.resolveResource;

  return contribution.modes.map((modeId) =>
    ctx.navigationTrees.registerContribution({
      id: `${contribution.id}.${modeId}`,
      owner: { kind: "mode", id: modeId, extensionId: "pstdio" },
      sourceExtensionId: "pstdio",
      declarationIndex: declarationIndex < 0 ? declarations[slot].length : declarationIndex,
      slot,
      order: contribution.order,
      defaultExpandedSectionIds: contribution.defaultExpandedSectionIds,
      resolveResource: (resource) => resolveResource?.({ modeId, resource }),
      getStructure: contribution.getStructure,
      getSections: ({ resource }) => contribution.getSections(ctx, { modeId, resource }),
    }),
  );
};
