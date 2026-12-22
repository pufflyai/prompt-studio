import type { KanbanRendererQueryParams } from "@pstdio/sdk/extensions";
import { readStableTicketPage } from "./read-ticket-page";
import { REVIEW_REQUEST_ITEMS_ATTRIBUTE } from "./review-request-summary";
import { readTicketDetails } from "./ticket-details";
import { TICKET_LINKED_RESOURCE_ITEMS_ATTRIBUTE, TICKET_LINKED_RESOURCES_ATTRIBUTE } from "./ticket-linked-resources";
import { presentTicketDetails } from "./ticket-presentation";
import { prepareTicketViewQuery, type TicketQueryContext } from "./ticket-view-selection";

const readTicketBoardPage = async (
  ctx: TicketQueryContext,
  input: Partial<KanbanRendererQueryParams>,
  includeFilterStatistics = false,
) => {
  const displayFields = input.page?.fields;
  const requested = (fields: string[]) => !displayFields || fields.some((field) => displayFields.includes(field));
  const showLinkedResources = requested([TICKET_LINKED_RESOURCES_ATTRIBUTE, TICKET_LINKED_RESOURCE_ITEMS_ATTRIBUTE]);

  return presentTicketDetails(
    await readTicketDetails(
      ctx,
      {
        page: input.page,
        filter: input.filter,
        sorts: input.sorts,
        groups: [input.settings?.columnGrouping ?? "status", input.settings?.rowGrouping ?? "none"],
        relationships: showLinkedResources,
        reviews: requested(["reviewRequests", REVIEW_REQUEST_ITEMS_ATTRIBUTE]),
      },
      includeFilterStatistics,
      prepareTicketViewQuery,
    ),
  );
};
export const queryTicketPage = (
  ctx: TicketQueryContext,
  input: Partial<KanbanRendererQueryParams>,
  signal?: AbortSignal,
  includeFilterStatistics = Boolean(input.page),
) =>
  readStableTicketPage(
    input.page?.cursor !== undefined || input.page?.revision !== undefined,
    () => readTicketBoardPage(ctx, input, includeFilterStatistics),
    signal,
  );
