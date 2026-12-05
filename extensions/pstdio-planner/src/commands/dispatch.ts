import { defineCommand, params } from "@pstdio/sdk/extensions";
import { readAttempt } from "../data/attempt-storage";
import { autoBuildDispatches, autoBuildDispatchPages } from "../data/auto-build-dispatches";
import { readAutoBuildMode } from "../data/auto-build-mode";
import { plannerWorkMode } from "../data/planner-work-mode";
import { withWriteGuard } from "../data/write-guard";
import {
  DeviceCapacityFullError,
  hasDeviceWorkspaceCapacity,
  requireDeviceWorkspaceCapacity,
} from "./auto-build-capacity";
import { dispatchedAttemptId, dispatchNext, dispatchWorkspaceId } from "./auto-build-dispatch";
import { readNextTickets } from "./next-tickets";

export const dispatchCommand = defineCommand({
  id: "dispatch",
  title: "Dispatch a ticket",
  cli: {
    description:
      "Start, resume, repair, update the stack of, or recover the workspace of one ticket that next-tickets lists. Rechecks readiness and capacity immediately before launch.",
    examples: ["pst pstdio.planner dispatch --ticket PS-12", "pst pstdio.planner dispatch --ticket PS-12 --base main"],
  },
  mutating: true,
  params: {
    ticket: params.text({ required: true }),
    expectedAction: params.text({ label: "Expected Planner action" }),
    requireAutoBuildOff: params.boolean({ label: "Require Auto Build to be off" }),
    base: params.text({ label: "Root target branch" }),
    workspaceId: params.text({ label: "Existing ticket workspace" }),
    // The CLI fills this from PSTDIO_SESSION_ID when an agent session runs the command.
    sessionId: params.text({ label: "Dispatching session" }),
  },
  async run(ctx, { ticket, sessionId, expectedAction, requireAutoBuildOff, ...input }) {
    async function guardDecision(action: string) {
      if (expectedAction && action !== expectedAction) return "action-changed";
      if (requireAutoBuildOff && (await readAutoBuildMode(ctx)).enabled) return "auto-build-active";
    }
    return withWriteGuard(ctx, "attempt-launch", async () => {
      const mode = await plannerWorkMode(ctx);
      const query = { base: input.base, ticket, limit: 1 };
      const { tickets: candidates, capacity, snapshot } = await readNextTickets(ctx, mode, query);
      const candidate = candidates.find((row) => row.id === ticket || row.ticket === ticket);
      if (!candidate)
        return {
          decision: "wait" as const,
          reason: capacity.running >= capacity.limit ? "capacity-full" : "ticket-not-ready",
        };
      const blocked = await guardDecision(candidate.action);
      if (blocked) return { decision: "wait" as const, reason: blocked };
      const targetWorkspaceId = await dispatchWorkspaceId(ctx, candidate, input.workspaceId);
      if (!(await hasDeviceWorkspaceCapacity(ctx, targetWorkspaceId)))
        return { decision: "wait" as const, reason: "device-capacity-full" };
      const beforeDispatch = async (baseHeadSha?: string) => {
        const blocked = await guardDecision(candidate.action);
        if (blocked) throw new Error(blocked);
        const next = await readNextTickets(ctx, await plannerWorkMode(ctx), query);
        await requireDeviceWorkspaceCapacity(ctx, targetWorkspaceId);
        const latest = next.tickets.find(({ id }) => id === candidate.id);
        if (!latest || latest.action !== candidate.action || latest.workspaceId !== candidate.workspaceId)
          throw new Error("The ticket is no longer ready. Read next-tickets again.");
        if (baseHeadSha && latest.baseHeadSha !== baseHeadSha)
          throw new Error("The dependency revision changed. Read next-tickets again before dispatching.");
        if (next.snapshot !== snapshot) throw new Error("Work changed before dispatch. Read next-tickets again.");
      };
      const result = await dispatchNext(ctx, candidate, beforeDispatch, {
        ...input,
        requireMergedDependencies: mode.requireMergedDependencies,
      }).catch((error: unknown) => {
        if (error instanceof DeviceCapacityFullError)
          return { decision: "wait" as const, reason: "device-capacity-full" };
        throw error;
      });
      if (
        sessionId &&
        ["started", "resumed", "queued"].includes(result.decision) &&
        "workspaceId" in result &&
        result.workspaceId
      ) {
        const id = dispatchedAttemptId(result);
        // dispatchedBy: the calling session can find and stop its own work later.
        await autoBuildDispatches(ctx, sessionId).put(id, {
          ...(id !== result.workspaceId ? { attemptId: id } : {}),
          workspaceId: result.workspaceId,
          dispatchedAt: new Date().toISOString(),
        });
      }
      return { ...result, ...(sessionId ? { dispatchedBy: sessionId } : {}) };
    });
  },
});

export const dispatchesCommand = defineCommand({
  id: "dispatches",
  title: "List dispatched work",
  cli: {
    description: "List attempts a session dispatched, with their current implementation session.",
    examples: ["pst pstdio.planner dispatches --session-id <session>"],
  },
  params: { sessionId: params.text({ required: true, label: "Dispatching session" }) },
  async run(ctx, { sessionId }) {
    const dispatches: Array<{
      attemptId: string;
      workspaceId: string;
      dispatchedAt: string;
      ticketId?: string;
      ticket?: string;
      implementationSessionId?: string;
    }> = [];
    for await (const page of autoBuildDispatchPages(ctx, sessionId))
      for (const dispatch of page) {
        const attempt = await readAttempt(ctx.storage, dispatch.attemptId);
        dispatches.push({
          ...dispatch,
          ...(attempt
            ? {
                ticketId: attempt.ticketId,
                ticket: attempt.ticketShorthand,
                implementationSessionId: attempt.implementationSessionId,
              }
            : {}),
        });
      }
    return { dispatchedBy: sessionId, dispatches };
  },
});
