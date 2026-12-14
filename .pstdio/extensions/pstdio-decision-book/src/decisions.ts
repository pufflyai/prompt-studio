import { z } from "zod";
import { pullRequest, verdictSchema } from "./audit";
import type { Rule } from "./model";

export const views = ["Decisions", "Ideas", "Conflicts"] as const;
export type DecisionView = (typeof views)[number];
export const tabCanvas = ".pstdio/extensions/pstdio-decision-book/src/tabs.canvas.tsx";
export const tabProposal = {
  question: "Keep every tab within reach.",
  domain: "Navigation",
  context:
    "In Prompt Studio, each open page has a tab across the top of its panel. When someone opens several pages side by side, a narrow panel can push the selected tab out of sight. A reader then has to scroll sideways just to find the page they are working on.",
  authority: "Human approval" as const,
  category: "Visual system" as const,
  choice:
    "Shrink tabs before moving the extra ones into a (…) menu so that people can reach every open page without scrolling. Keep the selected tab visible and preserve the original order.",
  rationale: "A user should be able to reach every tab without scrolling. Hiding some labels costs one extra click.",
  alternative: "Keep tabs in a scrollable row so that more labels stay readable at full size.",
  ref: "RB 4.A.5",
  conflict: "Keep tabs in one scrollable row and preserve their order.",
  canvas: tabCanvas,
};
const text = z.string().trim().min(1).max(4000);
export const categories = ["Behavior", "Architecture", "New view", "Visual system"] as const;
export const authorities = ["Human approval", "Review afterwards", "Agent decides"] as const;
export const proposalSchema = z.object({
  question: text,
  context: text.describe(
    "Describe the screen or workflow, who uses it, the trigger, current behavior and user impact. Define unfamiliar terms and include a concrete example for someone who has never used the product.",
  ),
  refs: z.array(z.string().trim().min(1).max(100)).optional(),
  domain: z.string().trim().min(1).max(80).optional(),
  authority: z.enum(authorities).optional(),
  pullRequests: z.array(pullRequest).max(12).optional(),
  category: z.enum(categories),
  choice: text,
  rationale: z.string().trim().max(4000).optional(),
  alternative: z.string().trim().max(4000).optional(),
  ref: z.string().trim().max(100),
  conflict: z.string().trim().max(4000),
  canvas: z.string().trim().max(512),
});
export type Proposal = z.infer<typeof proposalSchema>;
export const ruleRefs = (p?: Proposal) => [...new Set([p?.ref ?? "", ...(p?.refs ?? [])].filter(Boolean))];
const feedback = z.string().trim().max(4000).optional();
export const changeSchema = z.discriminatedUnion("type", [
  verdictSchema,
  z.object({ type: z.literal("discard-alternative") }),
  z.object({ type: z.literal("discard") }),
  z.object({ type: z.literal("restore") }),
  z.object({ type: z.literal("keep") }),
  z.object({ type: z.literal("propose"), proposal: proposalSchema }),
  z.object({
    type: z.literal("approve"),
    feedback,
    preview: text.optional(),
    replace: z.boolean().optional(),
    draftAmendment: z.boolean().optional(),
  }),
  z.object({ type: z.literal("reject"), feedback: text }),
  z.object({ type: z.literal("submit"), evidence: text, revision: text }),
  z.object({ type: z.literal("verify"), feedback, preview: text.optional() }),
  z.object({ type: z.literal("fix"), feedback: text }),
  z.object({ type: z.literal("retire"), feedback: text }),
  z.object({ type: z.literal("reopen") }),
]);
export type Change = z.infer<typeof changeSchema>;
export interface Decision {
  id: string;
  workspaceId: string;
  idea: string;
  description?: string;
  createdAt?: string;
  serial?: number;
  canonical?: Pick<Rule, "chapter" | "status" | "level" | "governing"> & {
    domain: string;
    group: "Core" | "Extensions";
  };
  stage:
    | "canonical"
    | "idea"
    | "discarded"
    | "proposed"
    | "approved"
    | "review"
    | "verified"
    | "rejected"
    | "retired"
    | "audited";
  proposal?: Proposal;
  preview?: string;
  history: ((Change | { type: "priority"; selected: boolean }) & {
    at: string;
    feedback?: string;
    proposal?: Proposal;
  })[];
}
export const capture = (id: string, workspaceId: string, idea: string, description?: string): Decision => ({
  id,
  workspaceId,
  idea: text.parse(idea),
  createdAt: new Date().toISOString(),
  ...(description?.trim() ? { description: text.parse(description) } : {}),
  stage: "idea",
  history: [],
});
export const isVisual = (proposal: Proposal) =>
  proposal.category === "New view" || proposal.category === "Visual system";
const checkProposal = (p: Proposal) => {
  if (isVisual(p) && !p.canvas) throw new Error("Link a Canvas preview for visual decisions.");
  if (
    p.canvas &&
    (!p.canvas.endsWith(".canvas.tsx") ||
      p.canvas.startsWith("/") ||
      p.canvas.includes("\\") ||
      p.canvas.split("/").some((part) => ["..", ".", ".git", ""].includes(part)))
  )
    throw new Error("Choose a project-relative .canvas.tsx file.");
  if (p.conflict && !p.ref) throw new Error("Link the conflicting rule.");
};
const targets: Record<Change["type"], Partial<Record<Decision["stage"], Decision["stage"]>>> = {
  "discard-alternative": {
    proposed: "proposed",
    approved: "approved",
    review: "review",
    verified: "verified",
    rejected: "rejected",
    retired: "retired",
    audited: "audited",
  },
  discard: { idea: "discarded", proposed: "discarded" },
  restore: { discarded: "idea" },
  keep: { approved: "approved", verified: "verified", review: "review" },
  audit: { idea: "audited" },
  propose: { idea: "proposed" },
  approve: { proposed: "approved" },
  reject: { proposed: "rejected" },
  submit: { approved: "review" },
  fix: { review: "approved" },
  verify: { review: "verified" },
  retire: { review: "retired", approved: "retired", verified: "retired" },
  reopen: {
    approved: "idea",
    verified: "idea",
    retired: "idea",
    rejected: "idea",
    proposed: "idea",
    review: "idea",
    audited: "idea",
  },
};
const previousStage = (item: Decision) => {
  const prior = [...item.history].reverse().find((event) => event.type === "propose" || event.type === "reopen");
  return prior?.type === "propose" ? "proposed" : "idea";
};
export function currentAlternative(item: Decision) {
  if (item.proposal) return item.proposal.alternative;
  const first = item.history[0];
  if (first?.type === "audit" && !item.history.some((e) => e.type === "discard-alternative"))
    return first.source.alternative;
}
function withoutAlternative(next: Decision, item: Decision) {
  if (!currentAlternative(item)) throw new Error("No alternative to discard.");
  if (item.proposal) {
    next.proposal = { ...item.proposal };
    delete next.proposal.alternative;
  }
  return next;
}
export const advance = (item: Decision, input: Change): Decision => {
  const action = changeSchema.parse(input);
  const stage = targets[action.type][item.stage];
  if (!stage) throw new Error("This decision has changed. Check its current stage.");
  const next: Decision = { ...item, stage, history: [...item.history, { ...action, at: new Date().toISOString() }] };
  switch (action.type) {
    case "discard-alternative":
      return withoutAlternative(next, item);
    case "restore":
      next.stage = previousStage(item);
      break;
    case "audit":
      if (item.history.length) throw new Error("Audit a new item.");
      if (action.verdict === "change" && !action.feedback) throw new Error("Describe the correction.");
      break;
    case "propose":
      checkProposal(action.proposal);
      next.proposal = action.proposal;
      break;
    case "approve":
      if (item.proposal?.canvas && !action.preview) throw new Error("Review the Canvas before approving.");
      if (item.proposal?.conflict && !action.replace) throw new Error("Resolve the conflict first.");
      if (action.draftAmendment && (!item.proposal?.conflict || !action.replace))
        throw new Error("Choose a conflicting rule to amend.");
      next.preview = action.preview;
      break;
    case "verify":
      if (item.preview && item.preview !== action.preview)
        throw new Error("The Canvas changed. Reopen for design review.");
      break;
    case "reopen":
      delete next.preview;
  }
  return next;
};
export const isApproved = (item: Decision) => ["approved", "verified", "review"].includes(item.stage);
export const queue = (items: Decision[], view: DecisionView, all = false) =>
  items.filter((item) => {
    if (item.canonical) return view === "Decisions";
    if (view === "Ideas")
      return (
        (all && item.stage === "discarded") ||
        item.stage === "idea" ||
        item.stage === "proposed" ||
        item.stage === "review"
      );
    if (view === "Conflicts") return item.stage === "proposed" && Boolean(item.proposal?.conflict);
    return isApproved(item) || (all && ["retired", "rejected", "audited"].includes(item.stage));
  });
export const tabExample = (id: string, workspaceId: string) =>
  advance(capture(id, workspaceId, "Make every open tab reachable without scrolling."), {
    type: "propose",
    proposal: tabProposal,
  });

interface Precedent {
  id: string;
  version: number;
  state: string;
  choice: string;
  correction?: string;
  verdict?: string;
}
function linkEvent(
  event: Extract<Decision["history"][number], { type: "propose" | "audit" }>,
  id: string,
  ref: string,
  version: number,
) {
  const source = event.type === "propose" ? event.proposal : event.source;
  if (source.ref !== ref && !(event.type === "propose" && event.proposal.refs?.includes(ref))) return;
  const row: Precedent = { id, version, state: event.type, choice: source.choice };
  if (event.type === "audit") row.verdict = event.verdict;
  return row;
}
function linkedHistory(item: Decision, ref: string) {
  const rows: Precedent[] = [];
  let current: Precedent | undefined;
  for (const [index, event] of item.history.entries()) {
    if (event.type === "reopen") {
      if (current) current.state = "reopened";
      current = undefined;
      continue;
    }
    if (event.type === "propose" || event.type === "audit") {
      current = linkEvent(event, item.id, ref, index + 1);
      if (!current) continue;
      rows.push(current);
    }
    if (!current || event.type === "discard-alternative" || event.type === "priority" || event.type === "keep")
      continue;
    current.state = event.type === "restore" ? "propose" : event.type;
    if (event.feedback) current.correction = [current.correction, event.feedback].filter(Boolean).join("\n");
  }
  return rows;
}
export function precedents(items: Decision[], ref: string) {
  return ref ? items.flatMap((item) => linkedHistory(item, ref)) : [];
}
