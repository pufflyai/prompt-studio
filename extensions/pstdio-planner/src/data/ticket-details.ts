import type { CollectionPageRequest, ViewFilterGroup, ViewSort } from "@pstdio/sdk/extensions";
import { readTicketRecords } from "./query-ticket-page";
import { reviewLinkProjectionFields } from "./review-link-projections";
import { readReviewCounts } from "./review-query-counts";
import { readTicketFilterStatistics } from "./ticket-filter-statistics";
import { ticketHierarchyFields } from "./ticket-hierarchy-fields";
import { ticketQuerySummary, ticketSummaryFields } from "./ticket-query-summary";
import { readTicketRelationships } from "./ticket-relationships";
import { plannerOwnerFor, readTicketParentLookup } from "./ticket-resource-hierarchy";
import { prepareTicketViewQuery, type TicketQueryContext } from "./ticket-view-selection";

const reviewRequestState = (archived: boolean, counts?: { pending: number; answered: number }) => {
  if (archived) return "";
  if (counts?.pending) return "requested";
  if (counts?.answered) return "answered";
  return "";
};

export interface DetailSelection {
  page?: CollectionPageRequest;
  filter?: ViewFilterGroup;
  sorts?: ViewSort[];
  groups: string[];
  relationships: boolean;
  reviews: boolean;
}
export const readTicketDetails = async (
  ctx: TicketQueryContext,
  input: DetailSelection,
  includeFilterStatistics = false,
) => {
  const displayFields = input.page?.fields;
  const prepared = await prepareTicketViewQuery(ctx, {
    page: input.page,
    fieldOverrides: ticketHierarchyFields,
    filter: input.filter,
    sorts: input.sorts,
    groups: input.groups,
    select: [
      ...ticketSummaryFields,
      "breadcrumb",
      ...["milestone", "milestoneDate", "milestoneState", "needsAttention", "reviewRequests"].filter(
        (field) => !displayFields || displayFields.includes(field),
      ),
    ],
  });
  const { scope, tags, statuses, metadata } = prepared;

  const { relationships: showLinkedResources, reviews: showReviews } = input;
  if (showLinkedResources && scope.fields) scope.fields = [...scope.fields, ...reviewLinkProjectionFields];

  // The same bounded review counts supply the card badges and the selected attribute.
  const reuseReviewCounts = showReviews && scope.fields?.includes("reviewRequests");
  if (reuseReviewCounts) scope.fields = scope.fields?.filter((field) => field !== "reviewRequests");
  // Filter statistics read the shared scope later and still need every filterable field.
  const selected = await readTicketRecords(ctx, scope);
  const tickets = selected.records.flatMap(({ fields }) => {
    const ticket = ticketQuerySummary(fields);
    return ticket ? [ticket] : [];
  });
  const extensionId = plannerOwnerFor(ctx);
  const [links, parents, reviews, statistics] = await Promise.all([
    showLinkedResources
      ? readTicketRelationships(
          ctx.resources,
          tickets.map(({ id }) => ({ type: "ticket", id, extensionId, projectId: ctx.projectId })),
        )
      : undefined,
    readTicketParentLookup(ctx, new Map(tickets.map((ticket) => [ticket.id, ticket]))),
    readReviewCounts(ctx.storage, showReviews ? tickets.map(({ id }) => id) : []),
    includeFilterStatistics ? readTicketFilterStatistics(ctx.storage, prepared, selected.page) : undefined,
  ]);
  const projections = new Map(selected.records.map(({ fields }) => [String(fields.id), fields]));
  if (reuseReviewCounts) {
    for (const ticket of tickets) {
      projections.get(ticket.id)!.reviewRequests = reviewRequestState(ticket.archived, reviews.get(ticket.id));
    }
  }
  // An empty selection has no subsequent relationship reads to reconcile with its page revision.
  if (tickets.length)
    await ctx.storage.records.query({
      index: "ticket-view",
      fields: [],
      limit: 0,
      orderBy: [],
      revision: prepared.revision,
    });

  return {
    projectId: ctx.projectId,
    extensionId,
    tags,
    statuses,
    deadlines: metadata.deadlines,
    tickets,
    links,
    parents: [...parents],
    reviews: [...reviews],
    projections: [...projections],
    page: statistics ? { ...selected.page, statistics } : selected.page,
  };
};
