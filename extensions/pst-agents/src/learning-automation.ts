import { defineCommand, defineHook, defineSchedule, sessionEvents } from "@pstdio/sdk/extensions";
import { admitLearning } from "./learning";
import { learningProcessCommand } from "./learning-commands";
import { learningPage } from "./learning-pages";
import { collectLearning } from "./learning-retention";
import { cancelLearning, learningIndex } from "./learning-storage";

export const learningCompletionHook = defineHook({
  id: "learning.completed",
  event: sessionEvents.completed,
  async run(ctx, { sessionId }) {
    // Lifecycle events are hints. G1's exact request receipt is authoritative.
    const page = await ctx.storage.records.query({
      index: "agent-runs",
      where: { field: "sessionId", op: "eq", value: sessionId },
      limit: 50,
      fields: ["id"],
    });
    for (const row of page.records) {
      const review = await admitLearning(ctx, String(row.fields.id));
      if (review?.state === "queued")
        await ctx.automation.enqueue({
          command: learningProcessCommand.ref,
          input: { params: { proposalId: review.id } },
          key: `learning:${review.id}`,
        });
    }
  },
});
export const learningDispatch = defineCommand({
  id: "learning.dispatch",
  title: "Resume learning reviews",
  async run(ctx) {
    await collectLearning(ctx);
    const sources = await learningPage(ctx, "sources", "agent-runs", {
      all: [
        { field: "createdAt", op: "gte", value: new Date(Date.now() - 90 * 86400000).toISOString() },
        { field: "status", op: "in", value: ["submitting", "uncertain", "submitted"] },
      ],
    });
    for (const row of sources.records) {
      try {
        const review = await admitLearning(ctx, String(row.fields.id));
        if (review?.state === "queued")
          await ctx.automation.enqueue({
            command: learningProcessCommand.ref,
            input: { params: { proposalId: review.id } },
            key: `learning:${review.id}`,
          });
      } catch {
        /* Revisit this source in a later bounded cycle. */
      }
    }
    const cancellations = await learningPage(ctx, "cancellations", learningIndex.name, {
      field: "cancellationPending",
      op: "eq",
      value: true,
    });
    for (const row of cancellations.records) {
      try {
        await cancelLearning(ctx, String(row.fields.id));
      } catch {
        /* Keep processing other independently owned reviews. */
      }
    }
    const page = await learningPage(ctx, "reviews", learningIndex.name, {
      field: "state",
      op: "in",
      value: ["admitting", "queued", "running"],
    });
    for (const row of page.records)
      await ctx.automation.enqueue({
        command: learningProcessCommand.ref,
        input: { params: { proposalId: String(row.fields.id) } },
        key: `learning:${String(row.fields.id)}:${Math.floor(Date.now() / 60000)}`,
      });
  },
});
export const learningSchedule = defineSchedule({
  id: "learning",
  title: "Resume learning reviews",
  schedule: "* * * * *",
  command: learningDispatch.ref,
});
