import { defineResourceKind, l10n, projectPrefix } from "@pstdio/sdk/extensions";
import { archiveTicketCommand } from "./commands/archive-ticket";
import { deleteTicketCommand } from "./commands/delete-ticket";
import { resolveTicketPathCommand } from "./commands/resolve-ticket-path";
import { resolveTicketResourcesCommand } from "./commands/resolve-ticket-resources";
import { startWorkCommand } from "./commands/start-work";
import { approveProposalCommand, breakIntoSubTicketsCommand, refineTicketCommand } from "./commands/ticket-actions";
import { ticketActivityContextCommand } from "./commands/ticket-activity";
import { ticketRelatedOpeningsCommand } from "./commands/ticket-related-openings";
import { unarchiveTicketCommand } from "./commands/unarchive-ticket";
import { ticketPathPrefixes } from "./data/draft-storage";

export const ticketResourceKind = defineResourceKind({
  id: "ticket",
  activity: { comments: true, changes: true, outcomes: true },
  activityContext: ticketActivityContextCommand.ref,
  prefix: projectPrefix(),
  relatedOpenings: ticketRelatedOpeningsCommand.ref,
  label: l10n("resourceKinds.ticket.label", "Ticket"),
  icon: "component",
  paths: ticketPathPrefixes.map((prefix) => ({ prefix, resolve: resolveTicketPathCommand.ref })),
  resolveMany: resolveTicketResourcesCommand.ref,
  actions: [
    { command: startWorkCommand.ref, label: startWorkCommand.title, icon: "play" },
    {
      command: refineTicketCommand.ref,
      label: l10n("kanbanRenderers.tickets.rowActions.refineTicket", "Refine ticket"),
      icon: "sparkles",
    },
    { command: approveProposalCommand.ref, icon: "check" },
    {
      command: breakIntoSubTicketsCommand.ref,
      label: l10n("kanbanRenderers.tickets.rowActions.breakIntoSubTickets", "Break into sub-tickets"),
      icon: "list-tree",
    },
    {
      command: archiveTicketCommand.ref,
      label: l10n("kanbanRenderers.tickets.rowActions.archive", "Archive"),
      icon: "archive",
      when: { metadata: { archived: false } },
    },
    {
      command: unarchiveTicketCommand.ref,
      label: l10n("kanbanRenderers.tickets.rowActions.unarchive", "Unarchive"),
      icon: "archive-restore",
      when: { metadata: { archived: true } },
    },
    {
      command: deleteTicketCommand.ref,
      label: l10n("kanbanRenderers.tickets.rowActions.delete", "Delete"),
      icon: "trash",
    },
  ],
});
