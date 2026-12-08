import { type CommandContext, defineCommand, params } from "@pstdio/sdk/extensions";
import { requireGitBase } from "../data/attempt-base";
import { attemptId } from "../data/attempt-identity";
import { readAttempt } from "../data/attempt-storage";
import { autoBuildDispatches } from "../data/auto-build-dispatches";
import { readAutoBuildMode } from "../data/auto-build-mode";
import { readAutoBuildSupervisor, saveAutoBuildSupervisor } from "../data/auto-build-supervisor";
import { resolveImplementationBase } from "../data/implementation-targets";
import { withWriteGuard } from "../data/write-guard";
import {
  DeviceCapacityFullError,
  hasDeviceWorkspaceCapacity,
  requireDeviceWorkspaceCapacity,
} from "./auto-build-capacity";
import { readAutoBuildResumptions, resumeAutoBuildAttempt } from "./auto-build-resume";
import { resumeStackRepair } from "./auto-build-stack";
import type { NextTicket } from "./next-ticket-types";
import { readNextTickets } from "./next-tickets";
import { repairAttempt } from "./repair-attempt";
import { startAttempt } from "./run-attempt";

export async function dispatchWorkspaceId(ctx: CommandContext, candidate: NextTicket, draftWorkspaceId?: string) {
  if (candidate.action === "recover-workspace") return undefined;
  if (candidate.action === "start")
    return draftWorkspaceId ?? (candidate.baseHeadSha ? undefined : (await ctx.workspaces.getDefault())?.id);
  if (candidate.action === "resume")
    return (await readAutoBuildResumptions(ctx, [candidate.id])).get(candidate.id)?.workspaceId;
  return candidate.workspaceId;
}

export async function dispatchNext(
  ctx: CommandContext,
  candidate: NextTicket,
  beforeDispatch: (head?: string) => Promise<void>,
  input: { base?: string; workspaceId?: string; requireMergedDependencies?: boolean },
) {
  const requireMergedDependencies = async () =>
    input.requireMergedDependencies ?? (await readAutoBuildMode(ctx)).requireMergedDependencies;
  if (candidate.action !== "start" && candidate.action !== "recover-workspace" && (input.base || input.workspaceId))
    throw new Error(
      "Existing attempts keep their workspace and base. Dispatch without overrides, then use update-stack to change the base.",
    );
  if (candidate.action === "resume") return resumeAutoBuildAttempt(ctx, candidate.id, beforeDispatch);
  if (candidate.action === "repair") {
    await beforeDispatch();
    return repairAttempt(
      ctx,
      {
        workspaceId: candidate.workspaceId!,
        expectedHeadSha: candidate.expectedHeadSha!,
        expectedRun: candidate.expectedRun,
        evidenceKey: candidate.evidenceKey,
        reason: candidate.detail!,
      },
      () => requireDeviceWorkspaceCapacity(ctx, candidate.workspaceId),
    );
  }
  if (candidate.action === "update-stack" && candidate.workspaceId)
    return resumeStackRepair(ctx, candidate.workspaceId, beforeDispatch, await requireMergedDependencies());
  if (candidate.action === "recover-workspace") {
    if (input.workspaceId) throw new Error("Recovery creates a fresh managed workspace. Omit workspace-id.");
    const previous = await readAttempt(ctx.storage, candidate.workspaceId!);
    if (!previous || !candidate.recoveryHeadSha) throw new Error("The recovery attempt changed. Query again.");
    const started = await startAttempt(
      ctx,
      {
        ticket: candidate.id,
        workspace: {
          providerId: "pstdio.worktree",
          params: { base: candidate.recoveryBaseSha ?? requireGitBase(previous).headSha },
        },
      },
      {
        beforeDispatch,
        beforeSessionStart: (workspaceId) => requireDeviceWorkspaceCapacity(ctx, workspaceId),
        requireMergedDependencies: await requireMergedDependencies(),
        recovery: { previous, headSha: candidate.recoveryHeadSha, detail: candidate.detail ?? "Workspace unavailable" },
      },
    );
    return {
      decision: "started" as const,
      ticket: candidate.ticket,
      ...(started.variant.id ? { attemptId: attemptId(started.variant) } : {}),
      workspaceId: started.workspace.id,
      sessionId: started.session.id,
    };
  }
  const base = input.base ?? (await resolveImplementationBase(ctx, await ctx.settings.all()));
  const started = await startAttempt(
    ctx,
    { ticket: candidate.id, ...(base ? { workspace: { providerId: "pstdio.worktree", params: { base } } } : {}) },
    {
      beforeDispatch,
      beforeSessionStart: (workspaceId) => requireDeviceWorkspaceCapacity(ctx, workspaceId),
      workspaceId: input.workspaceId,
      requireMergedDependencies: await requireMergedDependencies(),
    },
  );
  return {
    decision: "started" as const,
    ticket: candidate.ticket,
    ...(started.variant.id ? { attemptId: attemptId(started.variant) } : {}),
    workspaceId: started.workspace.id,
    sessionId: started.session.id,
  };
}

export const dispatchedAttemptId = (result: { workspaceId: string; attemptId?: unknown }) =>
  typeof result.attemptId === "string" ? result.attemptId : result.workspaceId;

export const autoBuildDispatchCommand = defineCommand({
  id: "auto-build.dispatch",
  title: "Dispatch an Auto Build ticket",
  cli: true,
  mutating: true,
  params: {
    ticket: params.text({ required: true }),
    revision: params.text({ required: true }),
    base: params.text({ label: "Root target branch" }),
    workspaceId: params.text({ label: "Existing ticket workspace" }),
  },
  async run(ctx, { ticket, revision, ...input }) {
    return withWriteGuard(ctx, "attempt-launch", async () => {
      const owner = await readAutoBuildSupervisor(ctx);
      const mode = await readAutoBuildMode(ctx);
      if (!mode.enabled || mode.revision !== revision)
        return { decision: "wait" as const, reason: "auto-build-stopped" };
      const {
        tickets: candidates,
        capacity,
        snapshot,
      } = await readNextTickets(ctx, mode, { base: input.base, ticket, limit: 1 });
      const candidate = candidates.find((row) => row.id === ticket || row.ticket === ticket);
      if (!candidate)
        return {
          decision: "wait" as const,
          reason: capacity.running >= capacity.limit ? "capacity-full" : "ticket-not-ready",
        };
      const targetWorkspaceId = await dispatchWorkspaceId(ctx, candidate, input.workspaceId);
      if (!(await hasDeviceWorkspaceCapacity(ctx, targetWorkspaceId)))
        return { decision: "wait" as const, reason: "device-capacity-full" };
      if (!owner.sessionId) return { decision: "wait" as const, reason: "supervisor-not-ready" };
      const beforeDispatch = async (baseHeadSha?: string) => {
        const current = await readAutoBuildMode(ctx);
        if (!current.enabled || current.revision !== revision) {
          throw new Error("Auto Build stopped or the ticket is no longer ready.");
        }
        const next = await readNextTickets(ctx, current, { base: input.base, ticket, limit: 1 });
        await requireDeviceWorkspaceCapacity(ctx, targetWorkspaceId);
        const latest = next.tickets.find(({ id }) => id === candidate.id);
        if (!latest || latest.action !== candidate.action || latest.workspaceId !== candidate.workspaceId)
          throw new Error("Auto Build stopped or the ticket is no longer ready.");
        if (baseHeadSha && latest.baseHeadSha !== baseHeadSha)
          throw new Error("The dependency revision changed. Read candidates again before dispatching.");
        if (next.snapshot !== snapshot) throw new Error("Work changed before dispatch. Read tickets next again.");
      };
      const result = await dispatchNext(ctx, candidate, beforeDispatch, input).catch((error: unknown) => {
        if (error instanceof DeviceCapacityFullError)
          return { decision: "wait" as const, reason: "device-capacity-full" };
        throw error;
      });
      if (["started", "resumed", "queued"].includes(result.decision) && "workspaceId" in result && result.workspaceId) {
        const id = dispatchedAttemptId(result);
        await autoBuildDispatches(ctx, owner.sessionId).put(id, {
          ...(id !== result.workspaceId ? { attemptId: id } : {}),
          workspaceId: result.workspaceId,
          dispatchedAt: new Date().toISOString(),
        });
        // The supervisor already knows about work it dispatched.
        await withWriteGuard(
          ctx,
          "auto-build-supervisor",
          async () => {
            const supervisor = await readAutoBuildSupervisor(ctx);
            const current = await readAutoBuildMode(ctx);
            if (!supervisor.sessionId || !current.enabled || current.revision !== revision) return;
            const { snapshot } = await readNextTickets(ctx, current, { limit: 1, scan: true });
            const latest = await readAutoBuildMode(ctx);
            if (!latest.enabled || latest.revision !== revision) return;
            await saveAutoBuildSupervisor(ctx, { ...supervisor, lastWake: snapshot });
          },
          () => undefined,
        ).catch((error: unknown) => {
          // The attempt and its receipt are already committed. A stale readback
          // must not report that successful dispatch as a failed start.
          ctx.logger.warn("Could not refresh Auto Build wake state after dispatch", {
            error: error instanceof Error ? error.message : String(error),
          });
        });
      }
      return result;
    });
  },
});
