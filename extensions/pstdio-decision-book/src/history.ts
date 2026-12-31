import type { Decision } from "./decisions";
import { ideaRef, type Rule, sameRule } from "./model";
import type { Amendment } from "./records";
import { choiceLabels, type Review } from "./reviews";

export interface HistoryEntry {
  key: string;
  text: string;
  at?: string;
  detail?: string;
}
export const newestFirst = <T extends { at?: string }>(entries: T[]) =>
  [...entries].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));

type Change = Pick<Amendment, "id" | "title" | "reason" | "operations" | "createdAt" | "updatedAt" | "appliedRevision">;
const undecided = ({ acceptedAt: _at, ...rule }: Rule) => ({ ...rule, status: "proposed" as const });
// The rule records its current acceptance, so the change behind it would show twice.
const isCurrentAcceptance = ({ appliedRevision, updatedAt, operations }: Change, acceptedAt?: string) =>
  !!appliedRevision &&
  !!acceptedAt &&
  updatedAt >= acceptedAt &&
  operations.every(
    ({ before, after }) =>
      before?.status === "proposed" && after?.status === "accepted" && sameRule(undecided(before), undecided(after)),
  );
export function amendmentEvents(change: Omit<Change, "operations">): HistoryEntry[] {
  const { id, title, reason, createdAt, updatedAt, appliedRevision } = change;
  const events = [{ key: `${id}:proposed`, text: `Proposed · ${title}`, at: createdAt, detail: reason }];
  if (!appliedRevision) return events;
  return [{ key: `${id}:applied`, text: `Applied · ${title}`, at: updatedAt }, ...events];
}
export function ruleHistory(item: Decision, amendments: Change[] = [], reviews: Review[] = []): HistoryEntry[] {
  const { canonical } = item;
  if (!canonical) return [];
  const { status, group, proposedAt, acceptedAt } = canonical;
  const entries = amendments
    .filter((change) => change.operations.some(({ before, after }) => (before ?? after)?.ref === item.id))
    .filter((change) => !isCurrentAcceptance(change, acceptedAt))
    .flatMap(amendmentEvents)
    .concat(reviewHistory(item.id, reviews));
  const accepted: HistoryEntry = { key: "accepted", text: `Accepted in ${group} · ${item.id}`, at: acceptedAt };
  const proposed: HistoryEntry = { key: "proposed", text: `Proposed in ${group} · ${ideaRef(item.id)}`, at: proposedAt };
  if (acceptedAt) entries.push(accepted);
  if (proposedAt) entries.push(proposed);
  // Rules written before dates were stored still show where they stand.
  return [
    ...(status === "accepted" && !acceptedAt ? [{ key: accepted.key, text: accepted.text }] : []),
    ...newestFirst(entries),
    ...(status === "proposed" && !proposedAt ? [{ key: proposed.key, text: proposed.text }] : []),
  ];
}
export const reviewHistory = (id: string, reviews: Review[] = []): HistoryEntry[] =>
  newestFirst(
    reviews
      .filter((review) => review.decision === id)
      .flatMap(({ id: key, context, at, answer }) => {
        const asked = { key: `${key}:review`, text: "Moved to review", at, detail: context };
        if (!answer) return [asked];
        const { choice } = answer;
        const detail = choice === "other" ? { detail: answer.feedback } : {};
        return [{ key: `${key}:answer`, text: `Answered: ${choiceLabels[choice]}`, at: answer.at, ...detail }, asked];
      }),
  );
