import type { ViewContribution, ViewRef } from "@pstdio/sdk/extensions";
import { l10n } from "@pstdio/sdk/extensions";
import {
  Action,
  Activity,
  Filters,
  Include,
  Panel,
  renderView,
  Spacer,
  Views,
} from "@pstdio/sdk/extensions/components";
import { archiveTicketCommand } from "./commands/archive-ticket";
import { deleteTicketCommand } from "./commands/delete-ticket";
import { startWorkCommand } from "./commands/start-work";
import { approveProposalCommand, breakIntoSubTicketsCommand, refineTicketCommand } from "./commands/ticket-actions";
import { unarchiveTicketCommand } from "./commands/unarchive-ticket";
import { ticketResourceKind } from "./resource-kinds";
export const renderBoard = <V extends ViewContribution>(source: V) =>
  renderView(source, (body) => (
    <>
      <Views />
      <Spacer />
      <Filters />
      {body}
    </>
  ));
const ticketActions = (
  <>
    <Action
      subject={ticketResourceKind.ref}
      command={startWorkCommand.ref}
      label={startWorkCommand.title}
      icon="play"
    />
    <Action
      subject={ticketResourceKind.ref}
      command={refineTicketCommand.ref}
      label={l10n("kanbanRenderers.tickets.rowActions.refineTicket", "Refine ticket")}
      icon="sparkles"
    />
    <Action subject={ticketResourceKind.ref} command={approveProposalCommand.ref} icon="check" />
    <Action
      subject={ticketResourceKind.ref}
      command={breakIntoSubTicketsCommand.ref}
      label={l10n("kanbanRenderers.tickets.rowActions.breakIntoSubTickets", "Break into sub-tickets")}
      icon="list-tree"
    />
    <Action
      subject={ticketResourceKind.ref}
      command={archiveTicketCommand.ref}
      label={l10n("kanbanRenderers.tickets.rowActions.archive", "Archive")}
      icon="archive"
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
      subject={ticketResourceKind.ref}
      command={unarchiveTicketCommand.ref}
      label={l10n("kanbanRenderers.tickets.rowActions.unarchive", "Unarchive")}
      icon="archive-restore"
      when={{ metadata: { archived: true } }}
    />
    <Action
      subject={ticketResourceKind.ref}
      command={deleteTicketCommand.ref}
      label={l10n("kanbanRenderers.tickets.rowActions.delete", "Delete")}
      icon="trash"
    />
  </>
);
export const renderTicket = <V extends ViewContribution>(source: V, view: ViewRef) =>
  renderView(source, (body) => (
    <>
      {ticketActions}
      <Panel id="ticket.properties" view={view} side="right" toggle="floating" />
      {body}
      <Activity />
    </>
  ));
export const renderRequests = <V extends ViewContribution>(source: V, view: ViewRef) =>
  renderView(source, (body) => (
    <>
      <Panel id="ticket.properties" view={view} side="right" toggle="floating" />
      {body}
    </>
  ));
/** The ticket's fields, then its files, tickets, workspaces and sessions. */
export const renderProperties = <V extends ViewContribution>(source: V, links: ViewRef) =>
  renderView(source, (body) => (
    <>
      {body}
      <Include view={links} />
    </>
  ));
