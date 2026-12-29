import { defineView, l10n } from "@pstdio/sdk/extensions";
import { Tree } from "@pstdio/sdk/extensions/components";
import { ticketsPage } from "./ticket-pages";

const title = l10n("navigation.projectPlanning", "Project Planning");

export const planningNavigation = defineView({
  id: "planning-navigation",
  title,
  body: {
    kind: "composed",
    render: () => (
      <Tree
        defaultExpandedSectionIds={["project-planning"]}
        body={() => [
          {
            id: "project-planning",
            label: title,
            collapsible: true,
            nodes: [
              {
                id: "tickets",
                label: l10n("kanbanRenderers.tickets.title", "Tickets"),
                icon: "square-kanban",
                target: { kind: "page", page: ticketsPage.ref },
              },
            ],
          },
        ]}
      />
    ),
  },
});
