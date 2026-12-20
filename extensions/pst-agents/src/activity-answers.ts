import { defineCommand, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { readActivityAnswers, readActivityTurn, readSessions } from "./activity-details";
import { ownedAgent } from "./commands";
import { loadRun } from "./runs";

export const activityIds = z
  .array(z.string().regex(/^[a-f0-9]{64}$/))
  .min(1)
  .max(12);
export const activityAnswers = defineCommand({
  id: "ui.activity.answers",
  title: "Read Supervisor replies",
  params: { agentId: params.text({ required: true }), ids: params.json({ required: true }) },
  async run(ctx, input) {
    const agent = await ownedAgent(ctx, input.agentId);
    const ids = activityIds.parse(input.ids);
    const readSession = readSessions(ctx);
    const readAnswer = readActivityAnswers(ctx);
    return Promise.all(
      ids.map(async (id) => {
        const run = (await loadRun(ctx.storage, id))?.run;
        if (!run || run.agentId !== agent.id || run.projectId !== ctx.projectId || run.triggerKind === "learning")
          return { id, answer: null };
        const { receipt, session } = await readActivityTurn(ctx, run, readSession);
        const answer = await readAnswer(receipt, run, session);
        return {
          id,
          answer: answer ?? null,
          opening: run.opening ?? (await readAnswer.readOpening(receipt, session, answer)),
        };
      }),
    );
  },
});
