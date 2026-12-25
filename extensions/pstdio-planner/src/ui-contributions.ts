import {
  defineNavigationTree,
  defineReactView,
  defineSettingsPanel,
  defineSettingsSection,
  defineViewMenu,
  l10n,
  type PageRef,
  packageAsset,
  viewDataEvents,
  workbenchModes,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { saveTicketContent } from "./commands/save-ticket-content";
import { listTicketFilesTree } from "./commands/ticket-files";
import { listTicketFilesPage } from "./commands/ticket-files-page";
import { queryTicketProperties } from "./commands/ticket-properties/query";
import { updateTicketProperty } from "./commands/ticket-properties/update";
import { REVIEW_REQUEST_ICON } from "./data/review-request-summary";
import { plannerTicketsChanged } from "./events";
import { milestonesChanged } from "./milestones/contracts";
import { controlsPresentation, filePresentation, treePresentation } from "./presentations";
import { loadTicketText } from "./text-source";
import { ticketNavigationStructure } from "./ticket-navigation-structure";
import { createTicketPages } from "./ticket-pages";
import { createTicketsBoard } from "./views/tickets-board";
import { queryWorkflowSettings, saveWorkflowSettings, workflowSettingKeys } from "./views/workflow-settings";

export { ticketResourceKind } from "./resource-kinds";

const createTagSettingsView = (baseUrl: string) =>
  defineReactView({
    id: "ticket-tags-settings",
    title: l10n("settingsPanels.ticketTags.title", "Ticket tags"),
    icon: "tag",
    entry: packageAsset("./src/views/tags-settings-panel.tsx", baseUrl),
    capabilities: ["commands.execute", "editing.session"],
  });
const createMilestonesSettingsView = (baseUrl: string) =>
  defineReactView({
    id: "timeline-settings",
    title: l10n("settingsPanels.timeline.title", "Milestones"),
    icon: "calendar",
    entry: packageAsset("./src/views/milestones-settings-panel.tsx", baseUrl),
    capabilities: ["commands.execute", "commands.query"],
  });
const createTicketFilesView = () =>
  defineComponentView({
    id: "ticket-files",
    title: l10n("panels.ticketFiles.title", "Files"),
    icon: "Files",
    presentation: treePresentation,
    source: {
      structure: ticketNavigationStructure,
      body: listTicketFilesTree,
      page: listTicketFilesPage,
      refreshEvents: [
        plannerTicketsChanged,
        viewDataEvents.sessionsChanged,
        viewDataEvents.workspacesChanged,
        viewDataEvents.resourceAnchorsChanged,
        viewDataEvents.resourcesChanged,
      ],
      defaultExpandedSectionIds: [
        "files",
        "parent",
        "depends-on",
        "required-by",
        "related",
        "sub-tickets",
        "workspaces",
        "sessions",
      ],
    },
  });

const projectPlanningTitle = l10n("navigation.projectPlanning", "Project Planning");

const createPlanningNavigation = (ticketsPage: PageRef) =>
  defineComponentView({
    id: "planning-navigation",
    title: projectPlanningTitle,
    presentation: treePresentation,
    source: {
      defaultExpandedSectionIds: ["project-planning"],
      body: (): import("@pstdio/sdk/extensions").TreeViewSection[] => [
        {
          id: "project-planning",
          label: projectPlanningTitle,
          collapsible: true,
          nodes: [
            {
              id: "tickets",
              label: l10n("kanbanRenderers.tickets.title", "Tickets"),
              icon: "square-kanban",
              target: { kind: "page", page: ticketsPage },
            },
          ],
        },
      ],
    },
  });

export const createPlannerUi = (baseUrl: string) => {
  const tagSettings = createTagSettingsView(baseUrl);
  const settingsSection = defineSettingsSection({ id: "planner", title: "Project Planner", order: 25 });
  const statusSettings = defineReactView({
    id: "ticket-status-settings",
    title: "Ticket status",
    icon: "status-progress",
    entry: packageAsset("./src/views/status-settings-panel.tsx", baseUrl),
    capabilities: ["commands.execute", "editing.session"],
  });
  const workflowSettings = defineComponentView({
    id: "workflow-settings",
    title: "Workflow & automation",
    icon: "Workflow",
    presentation: controlsPresentation,
    source: {
      query: queryWorkflowSettings,
      onApply: (ctx, input) => saveWorkflowSettings(ctx, input.values),
      refreshEvents: [plannerTicketsChanged],
    },
  });
  const milestonesSettings = createMilestonesSettingsView(baseUrl);
  const requests = defineReactView({
    id: "ticket-requests",
    title: l10n("requests.view.title", "Needs attention"),
    icon: REVIEW_REQUEST_ICON,
    entry: packageAsset("./src/views/ticket-review-requests.tsx", baseUrl),
    capabilities: ["commands.execute", "commands.query"],
  });
  const tickets = createTicketsBoard();
  const editor = defineComponentView({
    id: "ticket-editor",
    title: l10n("panels.ticketEditor.title", "Ticket"),
    presentation: filePresentation,
    source: {
      load: (ctx, input) => loadTicketText(ctx, { resource: input.renderer.resource }),
      refreshEvents: [plannerTicketsChanged],
      // Code files keep ordinary saves; public Markdown sessions own their own projection.
      save: (ctx, input) => saveTicketContent(ctx, { content: input.content, resource: input.renderer.resource }),
    },
  });
  const files = createTicketFilesView();
  const properties = defineComponentView({
    id: "ticket-properties",
    icon: "sliders-horizontal",
    title: l10n("controls.ticketProperties.title", "Properties"),
    presentation: controlsPresentation,
    source: {
      query: (ctx, input) => queryTicketProperties(ctx, input.renderer.resource),
      onValueChange: (ctx, input) => updateTicketProperty(ctx, input.renderer.resource, input),
      refreshEvents: [plannerTicketsChanged, milestonesChanged],
      emptyTitle: l10n("controls.ticketProperties.emptyTitle", "No ticket selected"),
    },
  });
  const { ticketDetailPage, ticketsPage, ticketBoardPanel, requestsPage } = createTicketPages(
    tickets.ref,
    editor.ref,
    requests.ref,
  );
  const planningNavigation = createPlanningNavigation(ticketsPage.ref);
  return {
    views: [
      statusSettings,
      tickets,
      editor,
      files,
      properties,
      tagSettings,
      requests,
      workflowSettings,
      milestonesSettings,
      planningNavigation,
    ],
    pages: [ticketsPage, ticketDetailPage, requestsPage],
    placements: [ticketBoardPanel],
    viewMenus: [
      defineViewMenu({
        id: "ticket.properties",
        owner: editor.ref,
        view: properties.ref,
        side: "right",
        placement: "first",
      }),
    ],
    navigationTrees: [
      defineNavigationTree({
        id: "planning-navigation",
        owner: workbenchModes.project,
        slot: "content",
        resourceScope: "project",
        view: planningNavigation.ref,
      }),
      defineNavigationTree({
        id: "ticket-files",
        owner: ticketDetailPage.ref,
        slot: "content",
        view: files.ref,
      }),
      defineNavigationTree({
        id: "ticket-requests-files",
        owner: requestsPage.ref,
        slot: "content",
        view: files.ref,
      }),
    ],
    settingsSections: [settingsSection],
    settingsPanels: [
      defineSettingsPanel({
        id: "workflow-settings",
        view: workflowSettings.ref,
        settingKeys: workflowSettingKeys,
        slot: workbenchSlots.projectSettings,
        section: settingsSection.ref,
      }),
      defineSettingsPanel({
        id: "ticket-status",
        view: statusSettings.ref,
        slot: workbenchSlots.projectSettings,
        section: settingsSection.ref,
      }),
      defineSettingsPanel({
        id: "ticket-tags",
        view: tagSettings.ref,
        slot: workbenchSlots.projectSettings,
        section: settingsSection.ref,
      }),
      defineSettingsPanel({
        id: "timeline",
        view: milestonesSettings.ref,
        slot: workbenchSlots.projectSettings,
        section: settingsSection.ref,
      }),
    ],
  };
};
