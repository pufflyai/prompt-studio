import { queryTicketNavigationPage } from "./navigation-page";
import type { TicketContext } from "./ticket-identity";
import { readTicketParentLookup } from "./ticket-resource-hierarchy";
import { ticketSummary } from "./ticket-summary";
import type { Ticket } from "./types";

export { queryTicketNavigationPage } from "./navigation-page";

export const readTicketNavigation = async (ctx: TicketContext, ticket: Ticket) => {
  const [dependencies, children, dependents] = await Promise.all([
    queryTicketNavigationPage(ctx, ticket, "depends-on"),
    queryTicketNavigationPage(ctx, ticket, "sub-tickets"),
    queryTicketNavigationPage(ctx, ticket, "required-by"),
  ]);
  const selected = new Map(
    [ticketSummary(ticket), ...dependencies.tickets, ...children.tickets, ...dependents.tickets].map((item) => [
      item.id,
      item,
    ]),
  );
  const lookup = await readTicketParentLookup(ctx, selected);
  return { tickets: [...lookup.values()], dependencies, children, dependents };
};
