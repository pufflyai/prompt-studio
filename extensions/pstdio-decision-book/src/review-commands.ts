import { type CommandContext, defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { z } from "zod";
import { decisionCommands } from "./decision-commands";
import { matchesId, titleOf } from "./decision-list";
import type { Decision } from "./decisions";
import { readBook } from "./read";
import { announce, readRecord, saveRecord } from "./records";
import { type Answer, answerMessage, answerSchema, choices, choicesFor, isOpenIdea, type Review } from "./reviews";

const required = params.text({ required: true });
const contextSchema = z.string().trim().min(1, "Say what the person needs to know.").max(8000);

async function decide(ctx: CommandContext, item: Decision, answer: Answer, bookDigest: string) {
  const target = { workspaceId: item.workspaceId, id: item.id };
  const version = item.history.length;
  if (answer.choice === "discard")
    return decisionCommands["decisions.discard"].run(ctx, { ...target, version, bookDigest, alternative: false });
  if (answer.choice !== "accept") return;
  if (item.canonical) return decisionCommands["decisions.accept"].run(ctx, { ...target, bookDigest });
  return decisionCommands["decisions.change"].run(ctx, { ...target, version, change: { type: "approve" } });
}
async function saveAnswer(ctx: CommandContext, review: Review, revision: string, given: Answer) {
  const answer = { ...given, at: new Date().toISOString() };
  try {
    await saveRecord(ctx.storage, "review", { ...review, answer }, revision);
  } catch (error) {
    if (given.choice !== "accept" && given.choice !== "discard") throw error;
    // The decision already stands. If the agent changed its question meanwhile, the answer still belongs to it.
    const { record, value } = await readRecord<Review>(ctx.storage, "review", review.id);
    if (!value?.answer) await saveRecord(ctx.storage, "review", { ...(value ?? review), answer }, record.revision);
  }
}
// The decision is saved by now, so a session that is gone must not undo it.
async function tell(ctx: CommandContext, review: Review, item: Decision, answer: Answer) {
  if (!review.sessionId) return;
  try {
    await ctx.sessions.followup({ sessionId: review.sessionId, prompt: answerMessage(item, answer) });
    return true;
  } catch {
    return false;
  }
}

export const reviewCommands = {
  "review.add": defineCommand({
    id: "review.add",
    title: l10n("book.review.add", "Request a review on an idea"),
    cli: true,
    mutating: true,
    params: {
      workspaceId: params.text(),
      id: required,
      context: params.longText({ required: true }),
      recommend: params.text(),
      sessionId: params.text(),
    },
    async run(ctx, input) {
      const context = contextSchema.parse(input.context);
      const recommend = z.enum(choices).optional().parse(input.recommend);
      const { sessionId } = input;
      if (sessionId && !(await ctx.sessions.get(sessionId))) throw new Error(`Session not found: ${sessionId}`);
      const { workspaceId, decisions, reviews } = await readBook(ctx, { workspaceId: input.workspaceId });
      const item = decisions.find((row) => matchesId(row, input.id));
      if (!item) throw new Error(`Unknown idea ${input.id}.`);
      if (!isOpenIdea(item)) throw new Error(`${input.id} is not an open idea.`);
      if (recommend === "alternative" && !choicesFor(item).includes(recommend))
        throw new Error(`${input.id} has no alternative to recommend.`);
      const waiting = reviews.find((review) => review.decision === item.id && !review.answer);
      // Someone may answer while this runs. Their answer must survive.
      const saved = waiting && (await readRecord<Review>(ctx.storage, "review", waiting.id));
      const open = saved?.value && !saved.value.answer ? saved : undefined;
      const review: Review = {
        id: open?.value?.id ?? ctx.storage.ids.create(),
        workspaceId,
        decision: item.id,
        context,
        recommend,
        sessionId,
        at: new Date().toISOString(),
      };
      await saveRecord(ctx.storage, "review", review, open?.record.revision);
      await announce(ctx, workspaceId);
      return review;
    },
  }),
  "review.list": defineCommand({
    id: "review.list",
    title: l10n("book.review.list", "List reviews and their answers"),
    cli: true,
    params: { workspaceId: params.text(), id: params.text() },
    async run(ctx, { workspaceId, id }) {
      const { reviews, decisions } = await readBook(ctx, { workspaceId });
      const items = new Map(decisions.map((item) => [item.id, item]));
      const key = id && (decisions.find((item) => matchesId(item, id))?.id ?? id);
      return reviews
        .filter((review) => (key ? review.decision === key : isOpenIdea(items.get(review.decision))))
        .sort((a, b) => a.at.localeCompare(b.at))
        .map((review) => {
          const item = items.get(review.decision);
          return { ...review, title: item && titleOf(item) };
        });
    },
  }),
  "review.answer": defineCommand({
    id: "review.answer",
    title: l10n("book.review.answer", "Answer a review"),
    mutating: true,
    params: {
      workspaceId: required,
      id: required,
      at: required,
      version: params.number({ required: true }),
      bookDigest: required,
      answer: params.json<Answer, { required: true }>({ required: true }),
    },
    async run(ctx, input) {
      // Agents ask. Only a person answers.
      if (ctx.invocation.source !== "dashboard") throw new Error("Answer reviews in the Decision Book dashboard.");
      const answer = answerSchema.parse(input.answer);
      const { workspaceId } = input;
      const { record, value: review } = await readRecord<Review>(ctx.storage, "review", input.id);
      if (!review || review.workspaceId !== workspaceId) throw new Error("Review not found.");
      if (review.answer) throw new Error("This review is already answered.");
      if (review.at !== input.at) throw new Error("The review changed. Read it again before you answer.");
      const { decisions, bookDigest } = await readBook(ctx, { workspaceId });
      const item = decisions.find((row) => matchesId(row, review.decision));
      if (!item || !isOpenIdea(item)) throw new Error("This idea is no longer open.");
      // The answer is about the text on the person's screen, not about a newer one.
      if (item.canonical ? bookDigest !== input.bookDigest : item.history.length !== input.version)
        throw new Error("The idea or the book changed. Read it again before you answer.");
      if (answer.choice !== "other" && !choicesFor(item).includes(answer.choice))
        throw new Error("This idea does not offer that choice.");
      await decide(ctx, item, answer, input.bookDigest);
      await saveAnswer(ctx, review, record.revision, answer);
      await announce(ctx, workspaceId);
      return { told: await tell(ctx, review, item, answer) };
    },
  }),
};
