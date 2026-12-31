import type { ChatInputQuestionPrompt } from "@pstdio/ui/chat-ui";
import { z } from "zod";
import { decisionId, titleOf } from "./decision-list";
import { currentAlternative, type Decision } from "./decisions";

export const choices = ["accept", "alternative", "discard"] as const;
export type Choice = (typeof choices)[number];
export const answerSchema = z.discriminatedUnion("choice", [
  z.object({ choice: z.enum(choices) }),
  z.object({ choice: z.literal("other"), feedback: z.string().trim().min(1).max(4000) }),
]);
export type Answer = z.infer<typeof answerSchema>;
/** An idea that an agent asked a person to decide, with what the person needs to know. */
export interface Review {
  id: string;
  workspaceId: string;
  decision: string;
  context: string;
  recommend?: Choice;
  sessionId?: string;
  at: string;
  answer?: Answer & { at: string };
}
export const isOpenIdea = (item?: Decision) => item?.stage === "idea";
// Accepting, discarding or restoring an idea elsewhere changes the queue without another record to keep in step.
export const reviewQueue = (reviews: Review[], items: Decision[]) => {
  const byId = new Map(items.map((item) => [item.id, item]));
  return reviews
    .filter((review) => !review.answer)
    .sort((a, b) => a.at.localeCompare(b.at))
    .flatMap((review) => {
      const item = byId.get(review.decision);
      return item && isOpenIdea(item) ? [{ review, item }] : [];
    });
};

/** Checking a Canvas design or replacing part of a rule has its own steps on the page of the idea. */
export const needsOwnPage = ({ proposal }: Decision) => !!(proposal?.canvas || proposal?.conflict);
/** The choices that make sense for this idea, with the recommendation first. */
export function choicesFor(item: Decision, recommend?: Choice) {
  const available = choices.filter((choice) => {
    if (choice === "accept") return !needsOwnPage(item);
    return choice !== "alternative" || !!currentAlternative(item)?.trim();
  });
  return available.sort((a, b) => Number(b === recommend) - Number(a === recommend));
}
export const choiceLabels = {
  accept: "Accept",
  alternative: "Use the alternative",
  discard: "Discard",
  other: "Other",
} satisfies Record<Answer["choice"], string>;
const describe = (item: Decision): Record<Choice, string> => ({
  accept: "Make it a decision as written.",
  alternative: currentAlternative(item) ?? "",
  discard: item.canonical ? "Remove it from the book." : "Move it to Discarded. You can restore it later.",
});
const optionLabel = (choice: Choice, recommend?: Choice) =>
  choice === recommend ? `${choiceLabels[choice]} (recommended)` : choiceLabels[choice];
export function toQuestion(item: Decision, review: Review) {
  const options = choicesFor(item, review.recommend);
  const descriptions = describe(item);
  return {
    // The shared form preselects the first option of async questions.
    delivery: options.includes(review.recommend as Choice) ? "async" : undefined,
    questions: [
      {
        id: `${review.id}:${review.at}`,
        question: "What should happen with this idea?",
        required: true,
        allowCustomAnswer: true,
        options: options.map((choice) => ({
          label: optionLabel(choice, review.recommend),
          description: descriptions[choice],
        })),
      },
    ],
  } satisfies ChatInputQuestionPrompt;
}
export function toAnswer(item: Decision, review: Review, text: string): Answer {
  const choice = choicesFor(item, review.recommend).find((entry) => optionLabel(entry, review.recommend) === text);
  return choice ? { choice } : { choice: "other", feedback: text };
}

const next = {
  accept: "The book already says so.",
  alternative:
    "Rewrite the idea to state its alternative and mark it accepted. Ask again only if something is still open.",
  discard: "It is already removed from the open ideas.",
  other: "Change the idea to match this answer. Request another review only if something is still open.",
} satisfies Record<Answer["choice"], string>;
/** What the session that asked is told. */
export function answerMessage(item: Decision, answer: Answer) {
  const said = answer.choice === "other" ? answer.feedback : choiceLabels[answer.choice];
  const subject = `Decision Book · ${decisionId(item)} “${titleOf(item)}”`;
  return [subject, `Answer: ${said}`, next[answer.choice]].join("\n");
}
