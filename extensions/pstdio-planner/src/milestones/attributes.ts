import { type KanbanRendererAttributeDescriptor, l10n } from "@pstdio/sdk/extensions";
import { REVIEW_REQUEST_ITEMS_ATTRIBUTE } from "../data/review-request-summary";
import type { Deadline } from "./contracts";

// Milestone and attention fields shown on Kanban, tables, and ticket properties.
export function ticketPlanningAttributes(deadlines: readonly Deadline[]) {
  const attributes: KanbanRendererAttributeDescriptor[] = [
    {
      id: "milestone",
      label: l10n("ticketProperties.milestone", "Milestone"),
      type: {
        kind: "enum",
        options: deadlines.map((deadline) => ({
          value: deadline.id,
          label: deadline.name || deadline.date,
          icon: "calendar",
        })),
      },
      filterable: true,
      displayable: true,
      groupable: true,
    },
    {
      id: "milestoneDate",
      label: l10n("ticketProperties.milestoneDate", "Milestone date"),
      type: { kind: "date" },
      filterable: true,
      displayable: true,
      sortable: true,
    },
    {
      id: "milestoneState",
      label: l10n("ticketProperties.milestoneProgress", "Milestone progress"),
      type: {
        kind: "enum",
        options: [
          { value: "unscheduled", label: l10n("ticketProperties.unscheduled", "Unscheduled") },
          { value: "open", label: l10n("ticketProperties.milestoneOpen", "Open") },
          { value: "complete", label: l10n("ticketProperties.milestoneComplete", "Complete") },
          {
            value: "completed-past",
            label: l10n("ticketProperties.milestoneCompletedPast", "Completed past milestone"),
          },
        ],
      },
      filterable: true,
      displayable: true,
    },
    {
      id: "needsAttention",
      label: l10n("ticketProperties.needsAttention", "Needs attention"),
      type: {
        kind: "enum",
        options: [
          { value: "yes", label: l10n("ticketProperties.yes", "Yes") },
          { value: "no", label: l10n("ticketProperties.no", "No") },
        ],
      },
      filterable: true,
      displayable: true,
      display: { kind: "badge-list", itemsAttributeId: REVIEW_REQUEST_ITEMS_ATTRIBUTE },
    },
    {
      id: "reviewRequests",
      label: l10n("ticketProperties.reviewRequests", "Review requests"),
      type: {
        kind: "enum",
        options: [
          {
            value: "requested",
            label: l10n("ticketProperties.reviewRequested", "Review requested"),
            icon: "user-round",
            color: "orange",
          },
          {
            value: "answered",
            label: l10n("ticketProperties.reviewAnswered", "Review answered"),
            icon: "user-check",
            color: "green",
          },
        ],
      },
      filterable: true,
      displayable: false,
    },
  ];
  return attributes;
}
