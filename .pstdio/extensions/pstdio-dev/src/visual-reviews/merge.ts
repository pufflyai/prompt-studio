import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import type { Entry } from "./reviews";

const mergePrompt = ({ pr, title, source }: Entry) =>
  [
    `The user approved PR #${pr} (${title}) in Visual reviews. The approved evidence is "${source}". Merge the PR now without asking again.`,
    "Follow the hand-off-visual-review skill, section After approval.",
  ].join("\n");

// Approval is the go-ahead to merge. Give it to the session that handed off the review.
export const requestMerge = async (ctx: ExtensionContextBase, review: Entry) => {
  const prompt = mergePrompt(review);
  try {
    const owner = review.session && (await ctx.sessions.get(review.session));
    if (owner) await ctx.sessions.followup({ sessionId: owner.id, prompt });
    else await ctx.sessions.create({ title: `Merge approved PR #${review.pr}`, prompt });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Approval saved, but no agent was asked to merge PR #${review.pr}: ${reason}`);
  }
};
