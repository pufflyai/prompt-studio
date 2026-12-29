import { defineView, l10n, viewDataEvents } from "@pstdio/sdk/extensions";
import { Action, Kanban } from "@pstdio/sdk/extensions/components";
import { archiveTicketColumnAction } from "../commands/archive-ticket";
import { attachTicketFileCommand } from "../commands/attach-ticket-file";
import { cleanupBoardCommand } from "../commands/cleanup-board";
import { createTicketCommand } from "../commands/create-ticket";
import { moveTicketOnBoard } from "../commands/move-ticket-on-board";
import { queryTicketRenderer } from "../commands/query-tickets";
import { setTicketAttribute } from "../commands/set-ticket-attribute";
import { buildTicketAttributes, TICKET_ARCHIVE_STATE_ACTIVE, TICKET_ARCHIVE_STATE_ATTRIBUTE_ID } from "../data/mappers";
import { resourceLinkTarget } from "../data/resource-link-target";
import { ticketBoard } from "../data/ticket-board";
import { ticketPageTarget } from "../data/ticket-page-target";
import { plannerSchemaChanged, plannerTicketsChanged } from "../events";
import { ticketPlanningAttributes } from "../milestones/attributes";
import { milestonesChanged } from "../milestones/contracts";
import { ticketCreateForm } from "../ticket-create-form";

export const ticketsBoard = defineView({
  id: ticketBoard.id,
  title: l10n("kanbanRenderers.tickets.title", "Tickets"),
  icon: "square-kanban",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Kanban
          supportsFieldsOnly
          queryMode="paged"
          initialPageSize={50}
          query={queryTicketRenderer}
          schemaRefreshEvents={[plannerSchemaChanged]}
          refreshEvents={[
            plannerTicketsChanged,
            milestonesChanged,
            viewDataEvents.sessionsChanged,
            viewDataEvents.workspacesChanged,
            viewDataEvents.resourceAnchorsChanged,
            viewDataEvents.resourcesChanged,
          ]}
          attributes={[...buildTicketAttributes([]), ...ticketPlanningAttributes([])]}
          onRowActivate={(ctx, { row }) => {
            if (!row.resource) return;
            ctx.navigation.open(resourceLinkTarget(ticketPageTarget(row.resource)));
          }}
          onAttributeChange={setTicketAttribute}
          onMove={moveTicketOnBoard}
          onColumnAction={archiveTicketColumnAction}
          defaultFilter={{
            conjunction: "and",
            rules: [
              {
                attributeId: TICKET_ARCHIVE_STATE_ATTRIBUTE_ID,
                condition: "is-any-of",
                value: [TICKET_ARCHIVE_STATE_ACTIVE],
              },
            ],
          }}
          defaultSorts={[{ attributeId: "created", direction: "desc" }]}
          createRow={{
            command: createTicketCommand.ref,
            columnParam: "statusId",
            ...ticketCreateForm,
            attributesParam: "attributes",
            attachments: {
              command: attachTicketFileCommand.ref,
              resourceParam: "ticketId",
              fileParam: "ref",
            },
          }}
          defaultSettings={{
            viewMode: "board",
            columnGrouping: "status",
            rowGrouping: "none",
            displayProperties: ["id", "workspace", "type", "priority", "needsAttention"],
          }}
          emptyTitle={l10n("kanbanRenderers.tickets.emptyTitle", "No tickets yet")}
          emptyDescription={l10n(
            "kanbanRenderers.tickets.emptyDescription",
            "Create a ticket to start tracking work for this project.",
          )}
        />
        <Action
          subject="view"
          command={cleanupBoardCommand.ref}
          label={l10n("commands.cleanupBoard.title", "Cleanup board")}
          icon="sparkles"
          placement="menu"
        />
      </>
    ),
  },
});
