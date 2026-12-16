import { commandRef, type KanbanRendererQueryParams } from "@pstdio/sdk/extensions";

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

export type EpicTypeBinding =
  | { status: "resolved"; tagId: string; optionId: string }
  | { status: "select-tag"; candidates: { id: string; name: string }[] }
  | { status: "select-option"; tagId: string; candidates: { id: string; name: string }[] };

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
export interface EpicQueryScope {
  typeTagId?: string;
  /** The Epic option ID in Planner's Type tag. Project comes from the command context. */
  epicOptionId: string;
  /** Board status keys, with the localized unassigned key last when present. */
  columnKeys?: string[];
  /** Each scope defaults to false. Use "all" to include both states. */
  archived?: boolean | "all" | "none";
  draft?: boolean | "all";
}

export const planner = {
  /** Page by board position, or read one eligible row by ID. Pass the cursor and revision to continue. */
  queryEpicRows: plannerCommand<
    EpicQueryScope & {
      sorts?: KanbanRendererQueryParams["sorts"];
      rowId?: string;
      limit?: number;
      cursor?: string;
      revision?: string;
    },
    { rows: { id: string; title: string; columnKey: string }[]; nextCursor: string | null; revision: string }
  >("query-epic-rows"),
  /** Details use stable option IDs. The count includes direct non-epic children across statuses before card filters. */
  readEpicDetails: plannerCommand<
    EpicQueryScope & { id: string },
    { shorthand: string; type: string; priority: string[]; linkedTicketCount: number } | null
  >("read-epic-details"),
  readTickets: plannerCommand<
    { limit?: number; cursor?: string },
    { tickets: PlannerTicket[]; total: number; cursor: string | null; revision: string }
  >("read-tickets"),
  readStatuses: plannerCommand<Record<string, never>, { statuses: PlannerStatus[] }>("ticket-status.read"),
  resolveEpicType: plannerCommand<{ tagId?: string; optionId?: string }, EpicTypeBinding>(
    "ticket-tag.resolve-epic-type",
  ),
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
