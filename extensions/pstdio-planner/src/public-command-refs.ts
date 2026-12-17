import { commandRef, type KanbanRendererQueryParams, type ViewFilterRule } from "@pstdio/sdk/extensions";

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
export interface TicketLaneQueryScope {
  /** Supply both IDs to select a tag option, or omit both for tickets with children. */
  tagId?: string;
  optionId?: string;
  /** Board status keys, with the localized unassigned key last when present. */
  columnKeys?: string[];
  /** Each scope defaults to false. Use "all" to include both states. */
  archived?: boolean | "all" | "none";
  draft?: boolean | "all";
}

export const planner = {
  /** Page by board position, or read one eligible row by ID. Pass the cursor and revision to continue. */
  queryTicketLaneRows: plannerCommand<
    TicketLaneQueryScope & {
      sorts?: KanbanRendererQueryParams["sorts"];
      rowId?: string;
      limit?: number;
      cursor?: string;
      revision?: string;
    },
    {
      rows: { id: string; title: string; columnKey: string }[];
      nextCursor: string | null;
      revision: string;
      /** Keeps tickets that appear in the lane out of the lower board. */
      baseRule?: ViewFilterRule;
    }
  >("query-ticket-lane-rows"),
  /** Counts direct children outside the selected lane tag option across statuses before card filters. */
  readTicketLaneDetails: plannerCommand<
    TicketLaneQueryScope & { id: string },
    { shorthand: string; optionId?: string; priority: string[]; linkedTicketCount: number } | null
  >("read-ticket-lane-details"),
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
