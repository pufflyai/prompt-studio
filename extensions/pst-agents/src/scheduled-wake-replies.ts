import { defineHook, sessionEvents } from "@pstdio/sdk/extensions";
import { confirmedReply } from "./activity-details";
import { changed } from "./events";
import { runIndex } from "./indexes";
import { isMatchingRunReceipt } from "./run-schema";
import { loadRun } from "./runs";
import { StaleRevision, saveRecords } from "./storage";

export const scheduledWakeCompletionHook = defineHook({
  id: "wakes.completed",
  event: sessionEvents.completed,
  async run(ctx, { sessionId }) {
    const page = await ctx.storage.records.query({
      index: runIndex.name,
      where: { field: "sessionId", op: "eq", value: sessionId },
      fields: ["id"],
      limit: 50,
    });
    for (const row of page.records) {
      const saved = await loadRun(ctx.storage, String(row.fields.id));
      if (!saved) continue;
      const { record, run } = saved;
      if (run.triggerKind !== "scheduled" || run.scheduledReply || !run.admissionKey || run.sessionId !== sessionId)
        continue;
      const receipt = await ctx.sessions.submissions.get({ key: run.admissionKey });
      if (!isMatchingRunReceipt(run, receipt) || receipt.sessionId !== sessionId || !receipt.assistantMessageIds.length)
        continue;
      const reply = await confirmedReply(ctx, receipt);
      if (!reply) continue;
      const { opening, answer } = reply;
      if (!opening && !answer) continue;
      try {
        await saveRecords(ctx.storage, [
          { recordId: record.recordId, expectedRevision: record.revision, set: wakePreview({ opening, answer }) },
        ]);
      } catch (error) {
        if (!(error instanceof StaleRevision)) throw error;
      }
      await changed(ctx, run.agentId);
    }
  },
});

function wakePreview({ opening, answer }: NonNullable<Awaited<ReturnType<typeof confirmedReply>>>) {
  return {
    ...(opening ? { "/opening": opening } : {}),
    ...(answer ? { "/scheduledReply": answer } : {}),
    "/requestStatus": "completed",
    "/exitCause": "completed",
  };
}
