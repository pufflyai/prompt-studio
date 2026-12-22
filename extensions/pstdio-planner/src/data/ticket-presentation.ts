import { attentionPanelTarget } from "../attention-panel";
import { ticketPlanningAttributes } from "../milestones/attributes";
import { buildTicketAttributes, createTicketRowMapper, statusToColumnConfig } from "./mappers";
import { readReviewLinkProjections } from "./review-link-projections";
import {
  REVIEW_REQUEST_ITEMS_ATTRIBUTE,
  reviewRequestCountSummary,
  reviewSummaryBadgeItems,
} from "./review-request-summary";
import type { readTicketDetails } from "./ticket-details";
import { appendLegacyPullRequestBadges, ticketRelationshipBadges } from "./ticket-linked-resources";
import { ticketPageTarget } from "./ticket-page-target";

export const presentTicketDetails = (facts: Awaited<ReturnType<typeof readTicketDetails>>) => {
  const { projectId, extensionId, tags, statuses, deadlines, tickets, page } = facts;
  const links = facts.links ? ticketRelationshipBadges(facts.links) : undefined;
  const parents = new Map(facts.parents),
    reviews = new Map(facts.reviews),
    projections = new Map(facts.projections);
  const attributes = [...buildTicketAttributes(statuses, tags), ...ticketPlanningAttributes(deadlines)];
  if (links) {
    for (const { id } of tickets)
      links.set(
        id,
        appendLegacyPullRequestBadges(links.get(id) ?? [], readReviewLinkProjections(projections.get(id)!), projectId),
      );
  }
  const toRow = createTicketRowMapper(projectId, tags, links, parents, extensionId);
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
    page,
    boardColumnConfigs: Object.fromEntries(statuses.map((status) => [status.id, statusToColumnConfig(status)])),
  };
  return result;
};
