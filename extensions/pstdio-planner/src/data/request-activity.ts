import {
  type CommandContext,
  defineHook,
  type ExtensionContextBase,
  eventRef,
  projectEvents,
} from "@pstdio/sdk/extensions";
import { reviewOutcomesCollection, reviewRequestsCollection } from "./review-request-storage";
import type { ReviewOutcome, ReviewRequest } from "./review-request-types";
import { preparePlannerIndexes } from "./storage-indexes";
import { ticketRecords } from "./ticket-records";
import { withQueuedWriteGuard } from "./write-guard";

type ActivityContext = Pick<ExtensionContextBase, "activity" | "storage" | "extensionId" | "projectId" | "logger">;

const requestActivity = eventRef<{ requestId: string }>({ extensionId: "pstdio.planner", id: "request.activity" });
export const notifyRequestActivity = (ctx: Pick<CommandContext, "events">, requestId: string) =>
  ctx.events.emit(requestActivity, { requestId });

const openedText = (request: ReviewRequest) =>
  `opened request "${request.title}" (${request.id}). Read it with pst pstdio.planner review-requests read --request-id ${request.id}`;
const closedText = (request: ReviewRequest, outcome: ReviewOutcome) =>
  outcome.kind === "cancelled"
    ? `withdrew request "${request.title}": ${outcome.reason}`
    : `closed request "${request.title}" as answered`;

const publishRequestActivity = (ctx: ActivityContext, request: ReviewRequest, phase: "open" | "closed", body: string) =>
  ctx.activity.publish(
    { type: "ticket", id: request.ticketId, extensionId: ctx.extensionId, projectId: ctx.projectId },
    { key: `request:${request.id}:${phase}`, kind: "change", body },
  );

// The pending delivery state is saved with each request transition. Both hooks publish as
// Planner so an acknowledged write with a lost response can be replayed with the same author.
export const flushRequestActivity = (ctx: ActivityContext, requestId: string) =>
  withQueuedWriteGuard(ctx, `request-activity:${requestId}`, async () => {
    try {
      const requests = reviewRequestsCollection(ctx.storage);
      const open = await requests.read(requestId);
      if (!open || !(await ticketRecords(ctx.storage).get(open.value.ticketId))) return;
      if (open.value.activityPending) {
        await publishRequestActivity(ctx, open.value, "open", openedText(open.value));
        await requests.updateIfUnchanged(requestId, open.revision, { ...open.value, activityPending: false });
      }
      const outcomes = reviewOutcomesCollection(ctx.storage);
      const close = await outcomes.read(requestId);
      if (close?.value.activityPending) {
        await publishRequestActivity(ctx, open.value, "closed", closedText(open.value, close.value));
        await outcomes.updateIfUnchanged(requestId, close.revision, { ...close.value, activityPending: false });
      }
    } catch (error) {
      ctx.logger.warn("Could not publish the request to ticket Activity", {
        request: requestId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

export const requestActivityHook = defineHook({
  id: "publish-request-activity",
  event: requestActivity,
  run: (ctx, { requestId }) => flushRequestActivity(ctx, requestId),
});

export const recoverRequestActivity = async (ctx: ActivityContext) => {
  await preparePlannerIndexes(ctx.storage);
  for (const index of ["review-request-pending-activity", "review-outcome-pending-activity"]) {
    let lastId: string | undefined;
    for (;;) {
      const page = await ctx.storage.records.query({
        index,
        where: {
          all: [
            { field: "pending", op: "eq", value: true },
            { field: "requestId", op: "notEmpty" },
            ...(lastId ? [{ field: "requestId", op: "gt" as const, value: lastId }] : []),
          ],
        },
        fields: ["requestId"],
        limit: 100,
      });
      const ids = page.records
        .map(({ fields }) => fields.requestId)
        .filter((id): id is string => typeof id === "string");
      if (!ids.length) break;
      for (const id of ids) await flushRequestActivity(ctx, id);
      lastId = ids.at(-1);
    }
  }
};

export const recoverRequestActivityHook = defineHook({
  id: "recover-request-activity",
  event: projectEvents.opened,
  run: recoverRequestActivity,
});
