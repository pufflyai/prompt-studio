import { defineHook, gitEvents, type MergePayload } from "@pstdio/sdk/extensions";
import { mergedSourceCommit, recordAttemptMerge } from "../data/attempt-merges";
import { markTicketsDone } from "../data/mark-tickets-done";
import { withWriteGuard } from "../data/write-guard";

export const MERGE_COMPLETION_RECEIPTS = "planner-merge-completions";

const mergedTicketIds = (payload: MergePayload, ticketId?: string) =>
  [...(payload.anchors ?? []), ...(payload.workspace?.anchors_json ?? [])]
    .filter((anchor) => anchor.type === "ticket" && (!ticketId || anchor.id === ticketId))
    .map((anchor) => anchor.id);

export const gitMergedHook = defineHook({
  id: "git-merged-mark-done",
  event: gitEvents.merged,
  async run(ctx, payload) {
    const workspaceId = payload.workspace?.id;
    const source = mergedSourceCommit(payload);
    if (source && (!payload.commitSha || !workspaceId)) throw new Error("The verified merge event is incomplete.");
    const receiptId = source ? JSON.stringify([workspaceId, payload.commitSha]) : undefined;
    const receipts = ctx.storage.collection<{ state: "started" | "applied" }>(MERGE_COMPLETION_RECEIPTS);
    const applyMerge = async () => {
      const prior = receiptId ? await receipts.get(receiptId) : undefined;
      if (prior?.state === "applied") return;
      if (prior?.state === "started")
        throw new Error(
          "The earlier merge's ticket status update could not be verified. Reconcile the ticket manually.",
        );
      const result = await recordAttemptMerge(ctx, payload);
      if (!result.complete) {
        if (receiptId) await receipts.put(receiptId, { state: "applied" });
        return;
      }
      const beforeWrite = receiptId ? () => receipts.createIfAbsent(receiptId, { state: "started" }) : undefined;
      const transition = await markTicketsDone(ctx, mergedTicketIds(payload, result.ticketId), beforeWrite);
      if (receiptId && !transition?.reason) await receipts.put(receiptId, { state: "applied" });
    };
    if (source && workspaceId)
      await withWriteGuard(ctx, "attempt-launch", () => withWriteGuard(ctx, `attempt:${workspaceId}`, applyMerge));
    else await applyMerge();
  },
});
