import { commandRef } from "@pstdio/sdk/extensions";

export interface PlannerTicket {
  id: string;
  shorthand: string;
  title: string;
  statusId: string | null;
  tagIds?: string[];
  draft?: boolean;
  createdAt: string;
  updatedAt: string;
  dependsOn?: string | string[] | null;
}

export interface PlannerStatus {
  id: string;
  name: string;
  sortOrder: number;
  icon?: string | null;
  color?: string | null;
}

export interface PlannerTagOption {
  id: string;
  name: string;
  sortOrder: number;
}

export interface PlannerTag {
  id: string;
  name: string;
  sortOrder: number;
  options: PlannerTagOption[];
}

export interface TicketWorkspaceRow {
  id: string;
  workspace: string;
  branch: string;
  path: string;
  active: boolean;
}

const plannerCommand = commandRef.forExtension({ publisher: "pstdio", name: "planner" });

// This module owns the planner's public command contract. Consumers import these
// references instead of repeating the planner identity or command ids.
export const planner = {
  readTickets: plannerCommand<
    { limit?: number; cursor?: string },
    { tickets: PlannerTicket[]; total: number; cursor: string | null; revision: string }
  >("read-tickets"),
  readStatuses: plannerCommand<Record<string, never>, { statuses: PlannerStatus[] }>("ticket-status.read"),
  readTags: plannerCommand<Record<string, never>, { tags: PlannerTag[] }>("ticket-tag.read"),
  // An old ticket number shared by several tickets after an offline merge returns every match.
  getTicket: plannerCommand<{ id: string }, PlannerTicket | PlannerTicket[] | null>("get-ticket"),
  setTicketAttribute: plannerCommand<{ rowId: string; attributeId: string; value: string }, PlannerTicket | null>(
    "set-ticket-attribute",
  ),
  refineTicket: plannerCommand<{ ticket: string }, { id: string }>("refine-ticket"),
  startWork: plannerCommand<
    { ticket: string; workspaceId?: string },
    { workspace: { id: string }; session: { id: string }; warnings: { message: string }[] }
  >("start-work"),
  startAdversarialReview: plannerCommand<{ ticket: string; workspaceId: string; base?: string }, { sessionId: string }>(
    "start-adversarial-review",
  ),
  readAdversarialReview: plannerCommand<
    { sessionId: string },
    { status: string; finished: boolean; findings: string | null }
  >("read-adversarial-review"),
  ticketWorkspaces: plannerCommand<{ id: string }, TicketWorkspaceRow[]>("ticket-workspaces"),
};
