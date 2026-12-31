import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { contributionRefId, resourceKey } from "@pstdio/sdk/extensions";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { createHomeModule, dashboardHomePage } from "@/home-page.fixture";
import { getWriter } from "@/lib/sync/collections";
import { selectDashboardProject } from "@/shared/app/project-context";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import { openSessionsPage } from "@/shared/workbench/page-navigation";
import { dashboardResourceParent } from "@/shared/workbench/resource-hierarchy";
import { createWorkbench, type WorkbenchCore, type WorkbenchModuleContext } from "@/workbench/public/index";
import { Workbench } from "@/workbench/public/react";
import {
  openWorkspaceFixture,
  registerWorkspaceProviderViews,
  workspacePages,
} from "@/workspaces-provider.test-support";
import { variants } from "../../workbench/public/canvas";
import { createCommandPaletteModule } from "../command-palette/module";
import { registerExtensionsDialog } from "../extensions/extensions-dialog";
import { createHeadersModule } from "../headers/module";
import { createHelpModule } from "../help/module";
import { AppHeader } from "../projects/components/app-header";
import { createProjectsModule } from "../projects/module";
import { createSessionsModule } from "../sessions/module";
import { createSettingsModule } from "../settings/module";
import { createWorkspacesModule } from "../workspaces/module";
import { seedSidenavStory } from "./dashboard-sidenav-story-data";
import { createSidenavModule } from "./module";

const PROJECT_ID = "demo-project";
const STORY_TICKET_PAGE_ID = "story.page.ticket";
const STORY_TICKET_PAGE_REF = { extensionId: "story", kind: "page" as const, id: "ticket" };
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});
const ticketsView = {
  id: "pstdio-planner.tickets",
  label: "Tickets",
  icon: "square-kanban",
};
const parentTicketResource = {
  type: "ticket",
  id: "PS-163",
  label: "PS-163 Workbench navigation",
  icon: "FileText",
  metadata: { projectId: PROJECT_ID },
};
const ticketResource = {
  type: "ticket",
  id: "PS-164",
  label: "PS-164 Sidenav resource sections",
  icon: "FileText",
  metadata: {
    projectId: PROJECT_ID,
    resourceParent: {
      type: "ticket",
      id: parentTicketResource.id,
      label: parentTicketResource.label,
      metadata: { shorthand: parentTicketResource.id },
    },
  },
};
const linkedWorkspaceResource = {
  type: "workspace",
  id: "PS-164_A1",
  label: "PS-164_A1",
  icon: "GitBranch",
  metadata: {
    projectId: PROJECT_ID,
    workspaceId: "PS-164_A1",
    workspaceShorthand: "PS-164_A1",
    resourceParent: {
      type: "ticket",
      id: ticketResource.id,
      label: ticketResource.label,
      metadata: ticketResource.metadata,
    },
  },
};
const createTicketsNavigationModule = () => ({
  id: "story.tickets-navigation",
  activate(ctx: WorkbenchModuleContext) {
    ctx.resources.registerKind({ kind: "ticket", label: "Ticket", icon: "FileText" });
    ctx.views.registerView({
      id: ticketsView.id,
      title: ticketsView.label,
      icon: ticketsView.icon,
      body: { kind: "react", render: (input) => <Box p="lg">{input.instance.resource?.label}</Box> },
    });
    ctx.resources.registerHierarchyProvider({
      id: "story.ticket-hierarchy",
      canResolve: (resource) => resource.type === "ticket",
      getParent: (resource) =>
        dashboardResourceParent(ctx, resource, PROJECT_ID) ?? { type: "view", viewId: ticketsView.id },
    });
    ctx.pages.registerPage({
      id: STORY_TICKET_PAGE_ID,
      ref: STORY_TICKET_PAGE_REF,
      title: ticketsView.label,
      icon: ticketsView.icon,
      path: "ticket",
      modeId: "project",
      parentId: contributionRefId(dashboardHomePage),
      resource: {
        kinds: [
          {
            kind: "resource-kind",
            id: "ticket",
          },
        ],
      },
      view: {
        kind: "view",
        id: ticketsView.id,
      },
    });
    ctx.navigationTrees.registerContribution({
      id: "story.tickets-navigation.project",
      owner: { kind: "mode", id: "project", extensionId: "pstdio" },
      sourceExtensionId: "story",
      declarationIndex: 0,
      getSections: () => [
        {
          id: "navigation.root",
          nodes: [
            {
              id: ticketsView.id,
              label: ticketsView.label,
              icon: ticketsView.icon,
              target: { kind: "page", page: STORY_TICKET_PAGE_REF, resource: ticketResource },
            },
          ],
        },
      ],
    });
    ctx.navigationTrees.registerContribution({
      id: "story.ticket-resource",
      owner: { kind: "page", id: STORY_TICKET_PAGE_ID, extensionId: "story" },
      sourceExtensionId: "story",
      declarationIndex: 1,
      getSections: (input) =>
        input.resource?.type === "ticket"
          ? [
              {
                id: "ticket",
                nodes: [{ id: "ticket-body", label: ticketResource.label, icon: "FileText" }],
              },
              {
                id: "files",
                label: "Files",
                collapsible: true,
                nodes: [{ id: "research.md", label: "research.md", icon: "FileText" }],
              },
              {
                id: "workspaces",
                label: "Workspaces",
                collapsible: true,
                nodes: [
                  {
                    id: resourceKey(linkedWorkspaceResource),
                    label: linkedWorkspaceResource.label,
                    icon: "GitBranch",
                    resource: linkedWorkspaceResource,
                    target: {
                      kind: "page",
                      page: workspacePages.workspace,
                      resource: {
                        type: linkedWorkspaceResource.type,
                        id: linkedWorkspaceResource.id,
                        label: linkedWorkspaceResource.label,
                        metadata: linkedWorkspaceResource.metadata,
                      },
                    },
                  },
                ],
              },
            ]
          : [],
    });
    for (const sectionId of ["files", "workspaces"]) {
      ctx.treeViews.setSectionExpanded(dashboardWidgetIds.dashboardSidenav, sectionId, true);
    }
    return [];
  },
});
const linkSessionsToWorkspace = () => {
  getWriter("workspace_sessions")?.truncateAndWrite([
    { id: "link-1", workspace_id: "workspace-1", session_id: "session-today-1" },
    { id: "link-2", workspace_id: "workspace-1", session_id: "session-yesterday" },
  ]);
};
const bootstrapWorkbench = () => {
  seedSidenavStory(PROJECT_ID);
  linkSessionsToWorkspace();
  const workbench = createWorkbench({ defaultPage: dashboardHomePage });
  registerWorkspaceProviderViews(workbench);
  workbench.navigationTrees.registerContribution({
    id: "story.workspace-navigation",
    owner: { kind: "mode", id: "project", extensionId: "pstdio" },
    sourceExtensionId: "pstdio",
    declarationIndex: 0,
    getSections: () => [
      {
        id: "navigation.root",
        nodes: [
          {
            id: "workspaces",
            label: "Workspaces",
            icon: "FolderGit2",
            target: { kind: "page", page: workspacePages.list },
          },
        ],
      },
    ],
  });
  for (const module of [
    createSidenavModule(),
    createCommandPaletteModule(),
    {
      id: "story.extensions",
      activate(ctx: WorkbenchModuleContext) {
        registerExtensionsDialog(ctx);
        return [];
      },
    },
    createWorkspacesModule(),
    createProjectsModule(),
    createHeadersModule(),
    createHelpModule(),
    createSessionsModule(),
    createSettingsModule(),
    createHomeModule(),
    createTicketsNavigationModule(),
  ]) {
    workbench.registerModule(module);
  }
  selectDashboardProject(workbench, { id: PROJECT_ID, name: "Prompt Studio" });
  workbench.pageLocations.setProject(PROJECT_ID);
  return workbench;
};
const openTicketPage = (workbench: WorkbenchCore) => {
  void workbench.navigation.openTarget({ kind: "page", page: STORY_TICKET_PAGE_REF, resource: ticketResource });
};
const openStartPage = (workbench: WorkbenchCore) =>
  void workbench.navigation.openTarget({ kind: "page", page: dashboardHomePage });
const meta = {
  fullscreen: true,
  decorators: [
    (Story) => (
      <QueryClientProvider client={queryClient}>
        <Story />
      </QueryClientProvider>
    ),
  ],
} satisfies CanvasMeta;

type Story = CanvasFrame;
const SidenavStory = (props: { open: (workbench: WorkbenchCore) => void }) => {
  const { open } = props;
  const [workbench] = useState(() => {
    const next = bootstrapWorkbench();
    open(next);
    return next;
  });
  return (
    <Box h="100dvh" w="full">
      <Workbench workbench={workbench} panelControlsPlacement="host" titleBar={<AppHeader workbench={workbench} />} />
    </Box>
  );
};
// F15: global collections stay fixed while the resource region is empty.
const ProjectModeState: Story = {
  id: "dashboard-sidenav--project-mode",
  render: () => <SidenavStory open={openStartPage} />,
};
const OverflowWithPinnedChrome: Story = {
  id: "dashboard-sidenav--overflow-with-pinned-chrome",
  name: "Overflow with pinned header and footer",
  render: () => (
    <SidenavStory
      open={(workbench) => {
        workbench.navigationTrees.registerContribution({
          id: "story.overflow.header",
          owner: { kind: "mode", id: "project", extensionId: "pstdio" },
          sourceExtensionId: "story.overflow",
          declarationIndex: 0,
          slot: "header",
          getSections: () => [
            {
              id: "overflow-header",
              nodes: [{ id: "overflow-header-item", label: "Pinned header" }],
            },
          ],
        });
        workbench.navigationTrees.registerContribution({
          id: "story.overflow.project",
          owner: { kind: "mode", id: "project", extensionId: "pstdio" },
          sourceExtensionId: "story.overflow",
          declarationIndex: 0,
          getSections: () =>
            Array.from({ length: 24 }, (_, index) => ({
              id: `overflow-${index}`,
              label: `Overflow group ${index + 1}`,
              nodes: [{ id: `overflow-item-${index}`, label: `Overflow item ${index + 1}` }],
            })),
        });
        openStartPage(workbench);
      }}
    />
  ),
};
// Aggregate collection: Workspaces is not duplicated in the resource region.
const WorkspacesView: Story = {
  id: "dashboard-sidenav--workspaces-view",
  render: () => <SidenavStory open={(workbench) => void openWorkspaceFixture(workbench)} />,
};
const WorkspacesViewHover: Story = {
  id: "dashboard-sidenav--workspaces-view-hover",
  render: () => <SidenavStory open={(workbench) => void openWorkspaceFixture(workbench)} />,
};
// F17: a separator marks the boundary before the ticket's resource tree.
const TicketMode: Story = {
  id: "dashboard-sidenav--ticket-mode",
  name: "Ticket page navigation",
  render: () => <SidenavStory open={openTicketPage} />,
};
// F22: the linked resource keeps the ticket ancestry and Back restores the selected ticket.
const TicketWorkspaceBackJourney: Story = {
  id: "dashboard-sidenav--ticket-workspace-back-journey",
  name: "Ticket linked workspace and back",
  render: () => <SidenavStory open={openTicketPage} />,
};
// Session mode: global collections stay fixed above an expanded Sessions group with inline creation.
const SessionMode: Story = {
  id: "dashboard-sidenav--session-mode",
  render: () => <SidenavStory open={(workbench) => void openSessionsPage(workbench)} />,
};
const ProjectFolder: Story = {
  id: "dashboard-sidenav--project-folder",
  name: "Project folder keeps project navigation",
  render: () => (
    <SidenavStory
      open={(workbench) => {
        const folder = workbench.resources
          .listResources("")
          .find(
            (entry) => entry.resource.type === "workspace" && entry.resource.metadata?.workspaceIsDefault,
          )?.resource;
        if (folder) openWorkspaceFixture(workbench, folder);
      }}
    />
  ),
};
// Workspace pages replace project navigation with their own sessions and a return control.
const WorkspaceResource: Story = {
  id: "dashboard-sidenav--workspace-resource",
  render: () => (
    <SidenavStory
      open={(workbench) => {
        const workspace = workbench.resources
          .listResources("")
          .find(
            (entry) => entry.resource.type === "workspace" && !entry.resource.metadata?.workspaceIsDefault,
          )?.resource;
        if (workspace) openWorkspaceFixture(workbench, workspace);
      }}
    />
  ),
};

export default { title: "Product/Workbench/Navigation/Sidebar" };

export const ProjectMode = {
  name: "Sidebar",
  fullscreen: true,
  ...variants(meta, {
    "Project mode": ProjectModeState,
    "Overflow with pinned header and footer": OverflowWithPinnedChrome,
    "Workspaces view": WorkspacesView,
    "Workspaces view hover": WorkspacesViewHover,
    "Ticket page navigation": TicketMode,
    "Ticket linked workspace and back": TicketWorkspaceBackJourney,
    "Session mode": SessionMode,
    "Project folder keeps project navigation": ProjectFolder,
    "Workspace resource": WorkspaceResource,
  }),
};
