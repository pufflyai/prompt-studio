import { readCollectionPage } from "@pstdio/sdk/data";
import type { KanbanRendererQueryParams } from "@pstdio/sdk/extensions";
import { attentionPanelTarget } from "../attention-panel";
import { createTicketRowMapper, statusToColumnConfig } from "./mappers";
import { readStableTicketPage } from "./read-ticket-page";
import { readReviewLinkProjections, reviewLinkProjectionFields } from "./review-link-projections";
import { readReviewCounts } from "./review-query-counts";
import {
  REVIEW_REQUEST_ITEMS_ATTRIBUTE,
  reviewRequestCountSummary,
  reviewSummaryBadgeItems,
} from "./review-request-summary";
import { readTicketFilterStatistics } from "./ticket-filter-statistics";
import {
  appendLegacyPullRequestBadges,
  loadTicketLinkedResources,
  TICKET_LINKED_RESOURCE_ITEMS_ATTRIBUTE,
  TICKET_LINKED_RESOURCES_ATTRIBUTE,
} from "./ticket-linked-resources";
import { ticketPageTarget } from "./ticket-page-target";
import { ticketQuerySummary } from "./ticket-query-summary";
import { plannerOwnerFor, readTicketParentLookup } from "./ticket-resource-hierarchy";
import { ticketViewComputedFields } from "./ticket-view-fields";
import { prepareTicketViewQuery, type TicketQueryContext, type TicketViewSelection } from "./ticket-view-selection";

const reviewRequestState = (archived: boolean, counts?: { pending: number; answered: number }) => {
  if (archived) return "";
  if (counts?.pending) return "requested";
  if (counts?.answered) return "answered";
  return "";
};

type TicketViewScope = Awaited<ReturnType<typeof prepareTicketViewQuery>>["scope"];

// Do not inspect relationships belonging only to unselected attributes.
const pageComputedFields = (scope: TicketViewScope) =>
  ticketViewComputedFields(scope.computed ?? {}, [
    ...(scope.fields ?? Object.keys(scope.computed ?? {})).map((field) => ({ field })),
    ...(scope.groups ?? []).map(({ indexField }) => ({ field: indexField })),
    scope.where,
    scope.search,
    scope.visible,
    scope.orderBy,
  ]);

export const readTicketViewPage = async (
  ctx: TicketQueryContext,
  input: Partial<KanbanRendererQueryParams>,
  selection: TicketViewSelection = {},
  displayFields?: readonly string[],
  includeFilterStatistics = false,
) => {
  const prepared = await prepareTicketViewQuery(ctx, input, selection);
  const { scope, tags, statuses, attributes } = prepared;
  const requested = (fields: string[]) => !displayFields || fields.some((field) => displayFields.includes(field));
  const showLinkedResources = requested([TICKET_LINKED_RESOURCES_ATTRIBUTE, TICKET_LINKED_RESOURCE_ITEMS_ATTRIBUTE]);
  if (showLinkedResources && scope.fields) scope.fields = [...scope.fields, ...reviewLinkProjectionFields];
  const showReviews = requested(["reviewRequests", REVIEW_REQUEST_ITEMS_ATTRIBUTE]);
  // The same bounded review counts supply the card badges and the selected attribute.
  const reuseReviewCounts = showReviews && scope.fields?.includes("reviewRequests");
  if (reuseReviewCounts) scope.fields = scope.fields?.filter((field) => field !== "reviewRequests");
  // Filter statistics read the shared scope later and still need every filterable field.
  const selected = await readCollectionPage(ctx.storage, { ...scope, computed: pageComputedFields(scope) });
  const tickets = selected.records.flatMap(({ fields }) => {
    const ticket = ticketQuerySummary(fields);
    return ticket ? [ticket] : [];
  });
  const extensionId = selection.owner ?? plannerOwnerFor(ctx);
  const [links, parents, reviews, statistics] = await Promise.all([
    showLinkedResources
      ? loadTicketLinkedResources(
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
  if (links) {
    for (const { id } of tickets)
      links.set(
        id,
        appendLegacyPullRequestBadges(
          links.get(id) ?? [],
          readReviewLinkProjections(projections.get(id)!),
          ctx.projectId,
        ),
      );
  }
  const toRow = createTicketRowMapper(ctx.projectId, tags, links, parents, extensionId);
  const rows = tickets.map((ticket) => {
    const mapped = toRow(ticket),
      fields = projections.get(ticket.id)!;
    const row = { ...mapped, resource: { ...mapped.resource, extensionId } };
    const review = reviews.get(ticket.id) ?? { total: 0, pending: 0, answered: 0 };
    return {
      ...row,
      target: ticketPageTarget(row.resource),
      attributes: {
        ...row.attributes,
        id: fields.breadcrumb,
        milestone: fields.milestone,
        milestoneDate: fields.milestoneDate,
        milestoneState: fields.milestoneState,
        needsAttention: fields.needsAttention,
        reviewRequests: fields.reviewRequests,
        [REVIEW_REQUEST_ITEMS_ATTRIBUTE]: reviewSummaryBadgeItems(
          reviewRequestCountSummary(review.total, review.pending),
          attentionPanelTarget(row.resource, selection.attentionPage),
        ),
      },
    };
  });
  const result = {
    rows,
    attributes,
    page: statistics ? { ...selected.page, statistics } : selected.page,
    boardColumnConfigs: Object.fromEntries(statuses.map((status) => [status.id, statusToColumnConfig(status)])),
  };
  // An empty selection has no subsequent relationship reads to reconcile with its page revision.
  if (tickets.length)
    await ctx.storage.records.query({
      index: "ticket-view",
      fields: [],
      limit: 0,
      orderBy: [],
      revision: prepared.revision,
    });
  return { ...prepared, result, tickets, projections, reviews, parents };
};

export const queryTicketPage = (
  ctx: TicketQueryContext,
  input: Partial<KanbanRendererQueryParams>,
  signal?: AbortSignal,
  includeFilterStatistics = Boolean(input.page),
) =>
  readStableTicketPage(
    input.page?.cursor !== undefined || input.page?.revision !== undefined,
    async () => (await readTicketViewPage(ctx, input, {}, input.page?.fields, includeFilterStatistics)).result,
    signal,
  );
