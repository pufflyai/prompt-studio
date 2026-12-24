import type { ViewRef } from "@pstdio/sdk/extensions";
import { l10n } from "@pstdio/sdk/extensions";
import { Action, composeSurface, ResourceActions, ViewPanel } from "@pstdio/sdk/extensions/components";
import { archiveTicketCommand } from "./commands/archive-ticket";
import { deleteTicketCommand } from "./commands/delete-ticket";
import { startWorkCommand } from "./commands/start-work";
import { approveProposalCommand, breakIntoSubTicketsCommand, refineTicketCommand } from "./commands/ticket-actions";
import { unarchiveTicketCommand } from "./commands/unarchive-ticket";
import { ticketResourceKind } from "./resource-kinds";

export const createSurface = (owner: ViewRef, view: ViewRef) =>
  composeSurface(
    <>
      <ResourceActions
        resource={ticketResourceKind.ref}
        id="header-overflow"
        placement="header-overflow"
        access="owner"
        label={l10n("resourceKinds.ticket.actions", "Ticket actions")}
      >
        <Action command={startWorkCommand.ref} label={startWorkCommand.title} icon="play" />
        <Action
          command={refineTicketCommand.ref}
          label={l10n("kanbanRenderers.tickets.rowActions.refineTicket", "Refine ticket")}
          icon="sparkles"
        />
        <Action command={approveProposalCommand.ref} icon="check" />
        <Action
          command={breakIntoSubTicketsCommand.ref}
          label={l10n("kanbanRenderers.tickets.rowActions.breakIntoSubTickets", "Break into sub-tickets")}
          icon="list-tree"
        />
        <Action
          command={archiveTicketCommand.ref}
          label={l10n("kanbanRenderers.tickets.rowActions.archive", "Archive")}
          icon="archive"
          placement="last"
          when={{ metadata: { archived: false } }}
        >
          {({ icon, label }) => (
            <>
              {icon}
              {label}
            </>
          )}
        </Action>
        <Action
          command={unarchiveTicketCommand.ref}
          label={l10n("kanbanRenderers.tickets.rowActions.unarchive", "Unarchive")}
          icon="archive-restore"
          placement="last"
          when={{ metadata: { archived: true } }}
        />
        <Action
          command={deleteTicketCommand.ref}
          label={l10n("kanbanRenderers.tickets.rowActions.delete", "Delete")}
          icon="trash"
          placement="last"
        />
      </ResourceActions>
      <ViewPanel id="ticket.properties" owner={owner} view={view} side="right" placement="first" />
    </>,
  );
