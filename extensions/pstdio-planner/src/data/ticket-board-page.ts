import type { KanbanRendererQueryParams } from "@pstdio/sdk/extensions";
import { attentionPanelTarget } from "../attention-panel";
import { ticketPlanningAttributes } from "../milestones/attributes";
import { buildTicketAttributes, createTicketRowMapper, statusToColumnConfig } from "./mappers";
import { readTicketRecords } from "./query-ticket-page";
import { readStableTicketPage } from "./read-ticket-page";
import { readReviewLinkProjections, reviewLinkProjectionFields } from "./review-link-projections";
import { readReviewCounts } from "./review-query-counts";
import {
  REVIEW_REQUEST_ITEMS_ATTRIBUTE,
  reviewRequestCountSummary,
  reviewSummaryBadgeItems,
} from "./review-request-summary";
import { ticketBoardQueryFields } from "./ticket-board";
import { readTicketFilterStatistics } from "./ticket-filter-statistics";
import {
  appendLegacyPullRequestBadges,
  loadTicketLinkedResources,
  TICKET_LINKED_RESOURCE_ITEMS_ATTRIBUTE,
  TICKET_LINKED_RESOURCES_ATTRIBUTE,
} from "./ticket-linked-resources";
import { ticketPageTarget } from "./ticket-page-target";
import { ticketQuerySummary, ticketSummaryFields } from "./ticket-query-summary";
import { plannerOwnerFor, readTicketParentLookup } from "./ticket-resource-hierarchy";
import { prepareTicketViewQuery, type TicketQueryContext } from "./ticket-view-selection";

const reviewRequestState = (archived: boolean, counts?: { pending: number; answered: number }) => {
  if (archived) return "";
  if (counts?.pending) return "requested";
  if (counts?.answered) return "answered";
  return "";
};

const readTicketBoardPage = async (
  ctx: TicketQueryContext,
  input: Partial<KanbanRendererQueryParams>,
  includeFilterStatistics = false,
) => {
  const displayFields = input.page?.fields;
  const prepared = await prepareTicketViewQuery(ctx, {
    page: input.page,
    fieldOverrides: ticketBoardQueryFields,
    filter: input.filter,
    sorts: input.sorts,
    groups: [input.settings?.columnGrouping ?? "status", input.settings?.rowGrouping ?? "none"],
    select: [
      ...ticketSummaryFields,
      "breadcrumb",
      ...["milestone", "milestoneDate", "milestoneState", "needsAttention", "reviewRequests"].filter(
        (field) => !displayFields || displayFields.includes(field),
      ),
    ],
  });
  const { scope, tags, statuses, metadata } = prepared;
  const attributes = [...buildTicketAttributes(statuses, tags), ...ticketPlanningAttributes(metadata.deadlines)];
  const requested = (fields: string[]) => !displayFields || fields.some((field) => displayFields.includes(field));
  const showLinkedResources = requested([TICKET_LINKED_RESOURCES_ATTRIBUTE, TICKET_LINKED_RESOURCE_ITEMS_ATTRIBUTE]);
  if (showLinkedResources && scope.fields) scope.fields = [...scope.fields, ...reviewLinkProjectionFields];
  const showReviews = requested(["reviewRequests", REVIEW_REQUEST_ITEMS_ATTRIBUTE]);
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
          attentionPanelTarget(row.resource),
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
  return result;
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
