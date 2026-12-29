import { definePage, definePlacement, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { REVIEW_REQUEST_ICON } from "./data/review-request-summary";
import { ATTENTION_PANEL, ticketDocumentPage, ticketRequestsPage, ticketsPageTarget } from "./data/ticket-page-target";
import { ticketResourceKind } from "./resource-kinds";
import { ticketEditor, ticketRequests } from "./ticket-views";
import { ticketsBoard } from "./views/tickets-board";

export const ticketBoardPanel = definePlacement({
  id: "ticket-board",
  mode: workbenchModes.project,
  region: "side",
  item: { kind: "view", view: ticketsBoard.ref, presence: "closed" },
  mountStrategy: "keep-mounted",
});
export const attentionPanel = definePlacement({
  id: ATTENTION_PANEL,
  mode: workbenchModes.project,
  region: "side",
  replaces: [{ kind: "page-slot", page: ticketsPageTarget.page, id: ATTENTION_PANEL }],
  item: { kind: "binding", binding: { kinds: [ticketResourceKind.ref], view: ticketRequests.ref } },
});
export const ticketsPage = definePage({
  id: "tickets",
  title: l10n("kanbanRenderers.tickets.title", "Tickets"),
  icon: "square-kanban",
  path: "tickets",
  mode: workbenchModes.project,
  view: ticketsBoard.ref,
});
export const ticketDetailPage = definePage({
  id: ticketDocumentPage.id,
  title: l10n("panels.ticketEditor.title", "Ticket"),
  icon: "component",
  path: ticketDocumentPage.path,
  document: ticketDocumentPage.document,
  mode: workbenchModes.project,
  parent: ticketsPage.ref,
  resource: { kinds: [ticketResourceKind.ref] },
  view: ticketEditor.ref,
});
export const requestsPage = definePage({
  id: ticketRequestsPage.id,
  title: l10n("requests.page.title", "Needs attention"),
  icon: REVIEW_REQUEST_ICON,
  parent: ticketsPage.ref,
  path: "ticket-requests",
  mode: workbenchModes.project,
  resource: { kinds: [ticketResourceKind.ref] },
  view: ticketRequests.ref,
});
