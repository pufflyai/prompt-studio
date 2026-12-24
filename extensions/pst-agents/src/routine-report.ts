import type { CommandContext, StorageGroup } from "@pstdio/sdk/extensions";
import { confirmedReply } from "./activity-details";
import { type AgentRun, isMatchingRunReceipt, loadRun } from "./run-schema";

export async function retainRoutineReply(ctx: CommandContext, run: AgentRun, edits: StorageGroup["edits"]) {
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
    recordId: saved.record.recordId,
    expectedRevision: saved.record.revision,
    set: { ...(answer ? { "/routineReply": answer } : {}), ...(opening ? { "/opening": opening } : {}) },
  });
}
