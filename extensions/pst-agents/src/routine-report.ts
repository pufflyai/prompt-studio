import type { CommandContext } from "@pstdio/sdk/extensions";
import { confirmedReply } from "./activity-details";
import { type AgentRun, isMatchingRunReceipt, loadRun } from "./run-schema";
import type { SupervisorEdit } from "./storage";

export async function retainRoutineReply(ctx: CommandContext, run: AgentRun, edits: SupervisorEdit[]) {
  if (!run.admissionKey || run.triggerKind !== "routine") return;
  const receipt = await ctx.sessions.submissions.get({ key: run.admissionKey });
  if (!isMatchingRunReceipt(run, receipt) || !receipt.assistantMessageIds.length) return;
  const reply = await confirmedReply(ctx, receipt);
  if (reply === undefined) return "retry";
  if (!reply) return;
  const { opening, answer } = reply;
  if (!opening && !answer) return;
  const saved = await loadRun(ctx.storage, run.id);
  if (!saved) return;
  edits.push({
    target: saved.record,
    set: { ...(answer ? { "/routineReply": answer } : {}), ...(opening ? { "/opening": opening } : {}) },
  });
}
