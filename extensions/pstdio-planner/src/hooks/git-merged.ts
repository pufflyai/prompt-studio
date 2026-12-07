import { defineHook, gitEvents } from "@pstdio/sdk/extensions";
import { recordAttemptMerge } from "../data/attempt-merges";
import { attemptEventsCollection } from "../data/attempt-storage";
import { markTicketsDone } from "../data/mark-tickets-done";
import { withWriteGuard } from "../data/write-guard";

export const gitMergedHook = defineHook({
  id: "git-merged-mark-done",
  event: gitEvents.merged,
  async run(ctx, payload) {
    const applyMerge = async () => {
      const result = await recordAttemptMerge(ctx, payload);
      if (!result.complete) return;
      const anchors = [...(payload.anchors ?? []), ...(payload.workspace?.anchors_json ?? [])];
      const transition = await markTicketsDone(
        ctx,
        anchors.filter((anchor) => anchor.type === "ticket").map((anchor) => anchor.id),
      );
      if (result.event && !transition?.reason) {
        const { event } = result;
        await attemptEventsCollection(ctx.storage).put(event.id, {
          ...event,
          metadata: { ...event.metadata, ticketCompletionApplied: true },
        });
      }
    };
    if (payload.workspace) await withWriteGuard(ctx, `attempt:${payload.workspace.id}`, applyMerge);
    else await applyMerge();
  },
});
