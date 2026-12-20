import { defineHook, sessionEvents } from "@pstdio/sdk/extensions";
import { confirmedReply } from "./activity-details";
import { changed } from "./events";
import { isMatchingRunReceipt } from "./run-schema";
import { loadRun } from "./runs";
import { StaleRevision, saveRecords } from "./storage";

export const scheduledWakeCompletionHook = defineHook({
  id: "wakes.completed",
  event: sessionEvents.completed,
  async run(ctx, { sessionId }) {
    const page = await ctx.storage.records.query({
      kind: "agent-runs",
      orderBy: "createdAt",
      desc: true,
      where: { sessionId },

      limit: 50,
    });
    for (const row of page.rows) {
      const saved = await loadRun(ctx.storage, String(row.value.id));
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
        await saveRecords(ctx.storage, [{ target: record, set: wakePreview({ opening, answer }) }]);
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
