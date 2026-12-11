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

export interface WorkspaceActivitySession {
  id: string;
  title: string;
  status: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface PlannerAttempt {
  /** Folder attempts own an identity separate from their execution workspace. */
  id?: string;
  workspaceId: string;
  workspaceShorthand: string;
  ticketId: string;
  ticketShorthand: string;
  implementationSessionId: string;
  /** @deprecated Use PlannerVariant and listVariants; ticket progress and session execution own workflow. */
  state: "implementing" | "review_ready" | "reviewing" | "approved" | "changes_requested" | "blocked" | "abandoned";
  revisions: Array<{
    revision: number;
    headSha: string;
    reviews: Array<{ id: string; sessionId: string | null; state: string }>;
  }>;
  createdAt: string;
  updatedAt: string;
}

export type PlannerVariant = Omit<PlannerAttempt, "state">;

export interface WorkspaceActivity {
  active: boolean;
  nextCursor: string | null;
  sessions: WorkspaceActivitySession[];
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
  automationPolicy: plannerCommand<Record<string, never>, { maxInProgress: number }>("automation-policy"),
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
  runAttempt: plannerCommand<
    { ticket: string },
    { decision: "started"; attempt: PlannerAttempt; session: { id: string } }
  >("run-attempt"),
  startAdversarialReview: plannerCommand<
    { ticket: string; workspaceId: string; attemptId?: string },
    { sessionId: string }
  >("start-adversarial-review"),
  readAdversarialReview: plannerCommand<
    { sessionId: string },
    { status: string; finished: boolean; findings: string | null }
  >("read-adversarial-review"),
  runReview: plannerCommand<
    { workspaceId: string; expectedRevision?: number },
    { review: { id: string }; session: { id: string } }
  >("run-review"),
  listVariants: plannerCommand<
    { limit?: number; cursor?: string },
    { variants: PlannerVariant[]; total: number; cursor: string | null; revision: string }
  >("list-variants"),
  /** @deprecated Use listVariants. */
  listAttempts: plannerCommand<
    { limit?: number; cursor?: string },
    { attempts: PlannerAttempt[]; total: number; cursor: string | null; revision: string }
  >("list-attempts"),
  reconcileAttempt: plannerCommand<
    { attemptId: string; workspaceId?: never } | { workspaceId: string; attemptId?: never },
    { decision: string; attempt: PlannerAttempt }
  >("reconcile-attempt"),
  ticketWorkspaces: plannerCommand<{ id: string }, TicketWorkspaceRow[]>("ticket-workspaces"),
  workspaceActivity: plannerCommand<{ workspaceId: string; limit?: number; cursor?: string }, WorkspaceActivity>(
    "workspace-activity",
  ),
};
