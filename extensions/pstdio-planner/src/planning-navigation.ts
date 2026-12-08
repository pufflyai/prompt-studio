import { commandRef, defineView, l10n, type PageRef, viewDataEvents } from "@pstdio/sdk/extensions";
import { timelinePage } from "./timeline/pages";

const projectPlanningTitle = l10n("navigation.projectPlanning", "Project Planning");

const supervisorPage = commandRef.forExtension({ publisher: "pstdio", name: "harness-hermes" })<
  Record<string, never>,
  PageRef
>("navigation.page");

export const createPlanningNavigation = (ticketsPage: PageRef) =>
  defineView({
    id: "planning-navigation",
    title: projectPlanningTitle,
    body: {
      kind: "tree",
      defaultExpandedSectionIds: ["project-planning"],
      refreshEvents: [viewDataEvents.extensionCatalogChanged],
      async body(ctx) {
        const supervisor = await ctx.commands.execute(supervisorPage, { params: {} }).catch(() => undefined);
        return [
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
              ...(supervisor?.ok
                ? [
                    {
                      id: "supervisor",
                      label: l10n("navigation.supervisor", "Supervisor"),
                      icon: "feather",
                      target: {
                        kind: "page" as const,
                        page: supervisor.value,
                      },
                    },
                  ]
                : []),
              {
                id: "timeline",
                label: timelinePage.title,
                icon: timelinePage.icon,
                target: { kind: "page", page: timelinePage.ref },
                hiddenByDefault: true,
              },
            ],
          },
        ];
      },
    },
  });
