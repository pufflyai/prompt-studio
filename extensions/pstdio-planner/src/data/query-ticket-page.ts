import type { KanbanRendererQueryParams } from "@pstdio/sdk/extensions";
import { attentionPanelTarget } from "../attention-panel";
import { createTicketRowMapper, statusToColumnConfig } from "./mappers";
import { readBoardPage } from "./read-board-page";
import { readStableTicketPage } from "./read-ticket-page";
import { readReviewLinkProjections } from "./review-link-projections";
import { readReviewCounts } from "./review-query-counts";
import {
  REVIEW_REQUEST_ITEMS_ATTRIBUTE,
  reviewRequestCountSummary,
  reviewSummaryBadgeItems,
} from "./review-request-summary";

import {
  appendLegacyPullRequestBadges,
  loadTicketLinkedResources,
  TICKET_LINKED_RESOURCE_ITEMS_ATTRIBUTE,
  TICKET_LINKED_RESOURCES_ATTRIBUTE,
} from "./ticket-linked-resources";
import { ticketPageTarget } from "./ticket-page-target";
import { numberedSummaries } from "./ticket-query-summary";
import { plannerOwnerFor, readTicketParentLookup } from "./ticket-resource-hierarchy";

import { prepareTicketViewQuery, type TicketQueryContext } from "./ticket-view-selection";

const reviewRequestState = (archived: boolean, counts?: { pending: number; answered: number }) => {
  if (archived) return "";
  if (counts?.pending) return "requested";
  if (counts?.answered) return "answered";
  return "";
};

export const readTicketViewPage = async (
  ctx: TicketQueryContext,
  input: Partial<KanbanRendererQueryParams>,

  displayFields?: readonly string[],
  includeFilterStatistics = false,
) => {
  const prepared = await prepareTicketViewQuery(ctx, input);
  const { tags, statuses, attributes } = prepared;
  const requested = (fields: string[]) => !displayFields || fields.some((field) => displayFields.includes(field));
  const showLinkedResources = requested([TICKET_LINKED_RESOURCES_ATTRIBUTE, TICKET_LINKED_RESOURCE_ITEMS_ATTRIBUTE]);

  const showReviews = requested(["reviewRequests", REVIEW_REQUEST_ITEMS_ATTRIBUTE]);
  const selected = await readBoardPage(ctx, prepared, input, { showLinkedResources, includeFilterStatistics });
  const tickets = await numberedSummaries(ctx, selected.records);
  const extensionId = plannerOwnerFor(ctx);
  const [links, parents, reviews] = await Promise.all([
    showLinkedResources
      ? loadTicketLinkedResources(
          ctx.resources,
          tickets.map(({ id }) => ({ type: "ticket", id, extensionId, projectId: ctx.projectId })),
        )
      : undefined,
    readTicketParentLookup(ctx, new Map(tickets.map((ticket) => [ticket.id, ticket]))),
    readReviewCounts(ctx.storage, showReviews ? tickets.map(({ id }) => id) : []),
  ]);
  const projections = new Map(selected.records.map(({ fields }) => [String(fields.logical), fields]));
  if (showReviews) {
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
    page: selected.page,
    boardColumnConfigs: Object.fromEntries(statuses.map((status) => [status.id, statusToColumnConfig(status)])),
  };
  await ctx.storage.records.readModels.validate({ at: prepared.revision });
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
    async () => (await readTicketViewPage(ctx, input, input.page?.fields, includeFilterStatistics)).result,
    signal,
  );
