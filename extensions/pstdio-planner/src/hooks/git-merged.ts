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
      const event = result.event;
      const events = attemptEventsCollection(ctx.storage);
      if (event) {
        await events.put(event.id, {
          ...event,
          metadata: { ...event.metadata, ticketCompletion: "started" },
        });
      }
      const transition = await markTicketsDone(
        ctx,
        anchors
          .filter((anchor) => anchor.type === "ticket" && (!result.ticketId || anchor.id === result.ticketId))
          .map((anchor) => anchor.id),
      );
      if (event) {
        await events.put(
          event.id,
          transition?.reason ? event : { ...event, metadata: { ...event.metadata, ticketCompletion: "applied" } },
        );
      }
    };
    const workspaceId = payload.workspace?.id;
    if (workspaceId)
      await withWriteGuard(ctx, "attempt-launch", () => withWriteGuard(ctx, `attempt:${workspaceId}`, applyMerge));
    else await applyMerge();
  },
});
