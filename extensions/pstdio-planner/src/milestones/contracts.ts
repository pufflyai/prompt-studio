// Share milestone shapes and the change event between commands and settings views.

import { eventRef } from "@pstdio/sdk/extensions";

// Keep the stored event id so existing subscribers still refresh.
export const milestonesChanged = eventRef<{ reason: string }>({
  extensionId: "pstdio.planner",
  id: "timeline.plan.changed",
});

// A milestone is stored as a deadline: a date with an optional name.
export interface Deadline {
  id: string;
  date: string;
  name?: string;
}

export interface MilestoneEntry {
  ticketId: string;
  deadlineId: string | null;
}

// Milestones with ticket assignments. Older projects stored this as one record, read only to migrate.
export interface StoredPlan {
  deadlines: Deadline[];
  order: MilestoneEntry[];
}
