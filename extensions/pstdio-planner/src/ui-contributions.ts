import {
  defineNavigationTree,
  defineSettingsPanel,
  defineSettingsSection,
  defineView,
  defineViewMenu,
  l10n,
  type PageRef,
  packageAsset,
  viewDataEvents,
  workbenchModes,
  workbenchSlots,
} from "@pstdio/sdk/extensions";
import { archiveTicketColumnAction } from "./commands/archive-ticket";
import { attachTicketFileCommand } from "./commands/attach-ticket-file";
import { createTicketCommand } from "./commands/create-ticket";
import { moveTicketOnBoard } from "./commands/move-ticket-on-board";
import { queryTicketRenderer } from "./commands/query-tickets";
import { saveTicketContent } from "./commands/save-ticket-content";
import { setTicketAttribute } from "./commands/set-ticket-attribute";
import { listTicketFilesTree } from "./commands/ticket-files";
import { listTicketFilesPage } from "./commands/ticket-files-page";
import { queryTicketProperties } from "./commands/ticket-properties/query";
import { updateTicketProperty } from "./commands/ticket-properties/update";
import { buildTicketAttributes, TICKET_ARCHIVE_STATE_ACTIVE, TICKET_ARCHIVE_STATE_ATTRIBUTE_ID } from "./data/mappers";
import { resourceLinkTarget } from "./data/resource-link-target";
import { REVIEW_REQUEST_ICON } from "./data/review-request-summary";
import { DEFAULT_TIMELINE_DISPLAY_PROPERTIES, ticketBoard, timelineBoard } from "./data/ticket-board";
import { ticketPageTarget } from "./data/ticket-page-target";
import { plannerSchemaChanged, plannerTicketsChanged } from "./events";
import { loadTicketText } from "./text-source";
import { ticketCreateForm } from "./ticket-create-form";
import { ticketNavigationStructure } from "./ticket-navigation-structure";
import { createTicketPages } from "./ticket-pages";
import { timelineViewSchema } from "./timeline/commands/view-schema";
import { planChanged } from "./timeline/contracts";
import { timelineTicketAttributes } from "./timeline/model/ticket-properties";
import { timelinePage } from "./timeline/pages";
import { queryWorkflowSettings, saveWorkflowSettings } from "./views/workflow-settings";

export { ticketResourceKind } from "./resource-kinds";

const createTagSettingsView = (baseUrl: string) =>
  defineView({
    id: "ticket-tags-settings",
    title: l10n("settingsPanels.ticketTags.title", "Ticket tags"),
    icon: "tag",
    body: {
      kind: "webview",
      entry: packageAsset("./src/views/tags-settings-panel.tsx", baseUrl),
      capabilities: ["commands.execute", "editing.session"],
    },
  });
const createTimelineSettingsView = (baseUrl: string) =>
  defineView({
    id: "timeline-settings",
    title: l10n("settingsPanels.timeline.title", "Milestones"),
    icon: "chart-no-axes-gantt",
    body: {
      kind: "webview",
      entry: packageAsset("./src/views/timeline-settings-panel.tsx", baseUrl),
      capabilities: ["commands.execute", "commands.query"],
    },
  });
const createTicketFilesView = () =>
  defineView({
    id: "ticket-files",
    title: l10n("panels.ticketFiles.title", "Files"),
    icon: "Files",
    body: {
      kind: "tree",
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
  defineView({
    id: "planning-navigation",
    title: projectPlanningTitle,
    body: {
      kind: "tree",
      defaultExpandedSectionIds: ["project-planning"],
      body: () => [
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
            {
              id: "timeline",
              label: timelinePage.title,
              icon: timelinePage.icon,
              target: { kind: "page", page: timelinePage.ref },
              hiddenByDefault: true,
            },
          ],
        },
      ],
    },
  });

export const createPlannerUi = (baseUrl: string) => {
  const tagSettings = createTagSettingsView(baseUrl);
  const settingsSection = defineSettingsSection({ id: "planner", title: "Project Planner", order: 25 });
  const statusSettings = defineView({
    id: "ticket-status-settings",
    title: "Ticket status",
    icon: "status-progress",
    body: {
      kind: "webview",
      entry: packageAsset("./src/views/status-settings-panel.tsx", baseUrl),
      capabilities: ["commands.execute", "editing.session"],
    },
  });
  const workflowSettings = defineView({
    id: "workflow-settings",
    title: "Workflow & automation",
    icon: "Workflow",
    body: {
      kind: "controls",
      query: queryWorkflowSettings,
      onApply: (ctx, input) => saveWorkflowSettings(ctx, input.values),
      refreshEvents: [plannerTicketsChanged],
    },
  });
  const timelineSettings = createTimelineSettingsView(baseUrl);
  const requests = defineView({
    id: "ticket-requests",
    title: l10n("requests.view.title", "Needs attention"),
    icon: REVIEW_REQUEST_ICON,
    body: {
      kind: "webview",
      entry: packageAsset("./src/views/ticket-review-requests.tsx", baseUrl),
      capabilities: ["commands.execute", "commands.query"],
    },
  });
  const tickets = defineView({
    id: ticketBoard.id,
    title: l10n("kanbanRenderers.tickets.title", "Tickets"),
    icon: "square-kanban",
    body: {
      kind: "kanban",
      queryMode: "paged",
      initialPageSize: 50,
      attributes: [...buildTicketAttributes([]), ...timelineTicketAttributes([])],
      query: queryTicketRenderer,
      schemaRefreshEvents: [plannerSchemaChanged],
      refreshEvents: [
        plannerTicketsChanged,
        planChanged,
        viewDataEvents.sessionsChanged,
        viewDataEvents.workspacesChanged,
        viewDataEvents.resourceAnchorsChanged,
        viewDataEvents.resourcesChanged,
      ],
      onRowActivate: (ctx, { row }) => {
        if (!row.resource) return;
        ctx.navigation.open(resourceLinkTarget(ticketPageTarget(row.resource)));
      },
      onAttributeChange: setTicketAttribute,
      onMove: moveTicketOnBoard,
      onColumnAction: archiveTicketColumnAction,
      defaultFilter: {
        conjunction: "and",
        rules: [
          {
            attributeId: TICKET_ARCHIVE_STATE_ATTRIBUTE_ID,
            condition: "is-any-of",
            value: [TICKET_ARCHIVE_STATE_ACTIVE],
          },
        ],
      },
      defaultSorts: [{ attributeId: "created", direction: "desc" }],
      createRow: {
        command: createTicketCommand.ref,
        columnParam: "statusId",
        ...ticketCreateForm,
        attributesParam: "attributes",
        attachments: {
          command: attachTicketFileCommand.ref,
          resourceParam: "ticketId",
          fileParam: "ref",
        },
      },
      defaultSettings: {
        viewMode: "board",
        columnGrouping: "status",
        rowGrouping: "none",
        displayProperties: ["id", "workspace", "type", "priority", "needsAttention"],
      },
      emptyTitle: l10n("kanbanRenderers.tickets.emptyTitle", "No tickets yet"),
      emptyDescription: l10n(
        "kanbanRenderers.tickets.emptyDescription",
        "Create a ticket to start tracking work for this project.",
      ),
    },
  });
  const timelineTickets = defineView({
    id: timelineBoard.id,
    title: l10n("timeline.page.title", "Project Timeline"),
    icon: "chart-no-axes-gantt",
    body: {
      ...tickets.body,
      queryMode: "static",
      maxRows: 1,
      query: timelineViewSchema,
      defaultSettings: { ...tickets.body.defaultSettings, displayProperties: DEFAULT_TIMELINE_DISPLAY_PROPERTIES },
    },
  });
  const editor = defineView({
    id: "ticket-editor",
    title: l10n("panels.ticketEditor.title", "Ticket"),
    body: {
      kind: "file",
      load: (ctx, input) => loadTicketText(ctx, { resource: input.renderer.resource }),
      refreshEvents: [plannerTicketsChanged],
      // Code files keep ordinary saves; public Markdown sessions own their own projection.
      save: (ctx, input) => saveTicketContent(ctx, { content: input.content, resource: input.renderer.resource }),
    },
  });
  const files = createTicketFilesView();
  const properties = defineView({
    id: "ticket-properties",
    icon: "sliders-horizontal",
    title: l10n("controls.ticketProperties.title", "Properties"),
    body: {
      kind: "controls",
      query: (ctx, input) => queryTicketProperties(ctx, input.renderer.resource),
      onValueChange: (ctx, input) => updateTicketProperty(ctx, input.renderer.resource, input),
      refreshEvents: [plannerTicketsChanged, planChanged],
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
      { ...tickets, body: { ...tickets.body, supportsFieldsOnly: true } },
      timelineTickets,
      editor,
      files,
      properties,
      tagSettings,
      requests,
      workflowSettings,
      timelineSettings,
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
        id: "ticket-status",
        view: statusSettings.ref,
        slot: workbenchSlots.projectSettings,
        section: settingsSection.ref,
      }),
      defineSettingsPanel({
        id: "workflow-settings",
        view: workflowSettings.ref,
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
        view: timelineSettings.ref,
        slot: workbenchSlots.projectSettings,
        section: settingsSection.ref,
      }),
    ],
  };
};
