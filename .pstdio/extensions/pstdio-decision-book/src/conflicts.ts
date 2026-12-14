import type { Decision } from "./decisions";

export interface Report {
  id: string;
  workspaceId: string;
  decision: string;
  other?: string;
  evidence: string;
}
export interface Conflict {
  other?: Decision;
  evidence: string;
  report?: string;
}
export function conflictsFor(items: Decision[], reports: Report[] = []) {
  const accepted = new Map(items.filter((item) => item.stage === "accepted").map((item) => [item.id, item]));
  const result = new Map<string, Conflict[]>();
  const add = (id: string, conflict: Conflict) => {
    const current = result.get(id) ?? [];
    current.push(conflict);
    result.set(id, current);
  };
  for (const { id, workspaceId, decision, other, evidence } of reports) {
    if (accepted.get(decision)?.workspaceId !== workspaceId || (other && !accepted.has(other))) continue;
    add(decision, { other: other ? accepted.get(other) : undefined, evidence, report: id });
  }
  for (const item of items) {
    const first = item.history[0];
    if (
      first?.type === "audit" &&
      first.source.assessment === "conflict" &&
      accepted.has(first.source.ref) &&
      item.stage !== "discarded" &&
      !item.history.some((event) => event.type === "verify")
    )
      add(first.source.ref, {
        evidence: [first.source.ticket, first.source.choice, first.source.evidence].join(" · "),
      });
    if (item.stage !== "accepted") continue;
    const p = item.proposal;
    const target = p && accepted.get(p.ref);
    if (
      p?.conflict &&
      target?.canonical &&
      target.proposal?.choice.includes(p.conflict) &&
      !(p.choice.includes(p.conflict) && target.proposal.choice.includes(p.choice))
    )
      add(item.id, { other: target, evidence: p.conflict });
    const review = [...item.history].reverse().find((e) => ["approve", "verify", "fix", "reopen"].includes(e.type));
    if (review?.type === "fix") add(item.id, { evidence: review.feedback });
  }
  return result;
}
