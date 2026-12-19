import { expect, test } from "bun:test";
import {
  amendmentEvents,
  bookGroups,
  canonicalDecisions,
  cardKey,
  decisionId,
  decisionTree,
  nextId,
  numberExisting,
} from "./decision-list";
import { advance, capture, precedents, proposalSchema, queue, tabExample } from "./decisions";
import { bookFixture } from "./model.fixture";
import { termsFor } from "./terms";

test("References only links matching Prompt Studio terms", () => {
  expect(termsFor("Idea, agent, decision, draft, tradeoff, implementation, conflict and project")).toEqual([]);
  expect(termsFor("Planner workspaces and Canvases for RBE 23.A.1")).toEqual(["Canvas", "Planner", "RBE", "Workspace"]);
});

const proposed = tabExample("IDEA-104", "w");
const accepted = advance(proposed, { type: "approve", preview: "example", replace: true });
const rejected = advance(proposed, { type: "reject", feedback: "Leave as is." });
test("Ideas combines proposals and drafts and the default Book shows only approved choices", () => {
  const items = [proposed, accepted, rejected, capture("new", "w", "Reduce clutter")];
  expect(queue(items, "Ideas").map((item) => item.stage)).toEqual(["idea", "idea"]);
  expect(queue(items, "Decisions")).toEqual([accepted]);
  expect(queue(items, "Decisions", true)).toEqual([accepted]);
  expect(decisionId(accepted)).toBe("D-104");
  expect(decisionId(proposed)).toBe("IDEA-104");
});
test("date groups use the local day of last activity and the domain is independent of date", () => {
  const now = new Date(2026, 1, 1, 12);
  const item = {
    ...accepted,
    history: accepted.history.map((e) => ({ ...e, at: new Date(2026, 0, 31, 23).toISOString() })),
  };
  expect(bookGroups([item], "Date", now)[0].label).toBe("Yesterday");
  expect(bookGroups([item], "Domain", now)[0].label).toBe("Navigation");
});
test("only approved decisions may be reaffirmed", () => {
  expect(() => advance(proposed, { type: "keep" })).toThrow();
  expect(advance(accepted, { type: "keep" }).stage).toBe("accepted");
});
test("revisiting pending evidence keeps the evidence and lets a reviewer retire with a reason", () => {
  const pending = advance(accepted, { type: "submit", revision: "example", evidence: "All controls are reachable." });
  expect(advance(pending, { type: "keep" }).stage).toBe("accepted");
  expect(() => advance(pending, { type: "retire", feedback: "" })).toThrow();
  expect(advance(pending, { type: "retire", feedback: "Replaced." }).stage).toBe("discarded");
});
test("proposal links must point to GitHub pull requests", () => {
  const item = capture("id", "w", "Hide old drafts");
  const propose = (link: string) =>
    advance(item, { type: "propose", proposal: { ...proposed.proposal!, pullRequests: [link] } });
  expect(() => propose("javascript:alert(1)")).toThrow();
  expect(() => propose("https://github.com/pufflyai/prompt-studio/pull/2406")).not.toThrow();
});
test("keeping a decision preserves the editor, changing stage resets it", () => {
  expect(cardKey(advance(accepted, { type: "keep" }))).toBe(cardKey(accepted));
  expect(cardKey(accepted)).not.toBe(cardKey(proposed));
});
test("a proposal requires context, supports several rules and can omit tradeoffs and alternatives", () => {
  const proposal = { ...proposed.proposal!, refs: ["RB 1.A.1"], rationale: undefined, alternative: undefined };
  expect(proposalSchema.safeParse({ ...proposal, context: "" }).success).toBe(false);
  const minimal = proposalSchema.parse(proposal);
  const row = advance(capture("IDEA-001", "w", "Tabs"), { type: "propose", proposal: minimal });
  expect(precedents([row], "RB 1.A.1")).toHaveLength(1);
  expect(precedents([row], minimal.ref)).toHaveLength(1);
});

test("numbering keeps legacy identities stable when new items arrive in another order", () => {
  const old = [capture("zz", "w", "One"), capture("aa", "w", "Two")];
  expect(nextId(old)).toBe("IDEA-003");
  const rows = numberExisting([capture(nextId(old), "w", "Three"), ...old]);
  expect(rows.map((item) => decisionId(item))).toEqual(["IDEA-003", "IDEA-002", "IDEA-001"]);
  expect(rows[1].id).toBe("zz");
});

test("versioned proposals stay ideas until accepted", () => {
  const { chapters, rules } = bookFixture();
  const items = canonicalDecisions("w", chapters, [
    { ...rules[0], rationale: "Tradeoff", alternative: "Another option" },
    { ...rules[1], status: "proposed" },
  ]);
  expect(items[0].proposal).toMatchObject({
    choice: rules[0].statement,
    context: "Workspaces",
    rationale: "Tradeoff",
    alternative: "Another option",
    ref: rules[0].ref,
  });
  expect(queue(items, "Decisions").map((row) => [decisionId(row), row.canonical?.status])).toEqual([
    ["RB 1.A.1", "accepted"],
  ]);
  expect(queue(items, "Ideas", true)).toEqual([items[1]]);
  expect(bookGroups(items, "Domain")[0].label).toBe("Workspaces");
});

test("the hierarchy keeps chapter and reference numbers in order and preserves governing links", () => {
  const { rules } = bookFixture();
  const chapters = [
    { id: 10, title: "Agents", group: "Core" as const },
    { id: 2, title: "Workspaces", group: "Core" as const },
    { id: 1, title: "Canvas", group: "Extensions" as const },
  ];
  const items = canonicalDecisions("w", chapters, [
    { ...rules[0], ref: "RBE 1.A.1" },
    { ...rules[0], ref: "RB 10.A.1", chapter: 10 },
    { ...rules[0], ref: "RB 2.A.10", chapter: 2, level: 3, governing: ["RB 2.A.2", "RB 1.A.3"] },
    { ...rules[0], ref: "RB 2.A.2", chapter: 2 },
  ]);
  const groups = bookGroups(items, "Hierarchy");
  expect(groups.map((group) => group.rows.map((item) => item.id))).toEqual([
    ["RB 2.A.2", "RB 2.A.10"],
    ["RB 10.A.1"],
    ["RBE 1.A.1"],
  ]);
  expect(groups.map((g) => g.area)).toEqual(["Core", "Core", "Extensions"]);
  expect(groups[0].label).toBe("RB2 · Workspaces");
  const render = (row: typeof accepted) => ({ id: row.id, title: row.idea });
  const { items: tree, expanded } = decisionTree(groups, render, false);
  expect(tree.map((g) => [g.title, g.countBadge])).toEqual([
    ["Core", 3],
    ["Extensions", 1],
  ]);
  const [first, second] = tree[0].children!;
  expect(first.children?.map((row) => row.id)).toEqual(["RB 2.A.2", "RB 2.A.10"]);
  expect(expanded[first.id]).toBe(true);
  expect(expanded[second.id]).toBe(false);
  expect(decisionTree(groups, render, true).expanded[second.id]).toBe(true);
  expect(decisionTree(bookGroups([accepted], "Domain"), render, false).items[0].children?.[0].id).toBe(accepted.id);
  expect(groups[0].rows[1].canonical).toMatchObject({ governing: ["RB 2.A.2", "RB 1.A.3"] });
});

test("discarding an alternative leaves the proposal, approval, conflict and past choices intact", () => {
  for (const original of [proposed, accepted]) {
    const next = advance(original, { type: "discard-alternative" });
    expect(next.stage).toBe(original.stage);
    expect(cardKey(next)).toBe(cardKey(original));
    expect(next.preview).toBe(original.preview);
    expect(next.proposal?.alternative).toBeUndefined();
    expect(next.proposal?.choice).toBe(original.proposal?.choice);
    expect(next.proposal?.conflict).toBe(original.proposal?.conflict);
    expect(next.history[0].proposal?.alternative).toBeTruthy();
    expect(precedents([next], original.proposal!.ref)).toEqual(precedents([original], original.proposal!.ref));
    expect(() => advance(next, { type: "discard-alternative" })).toThrow();
  }
});

test("reviewing an amendment preserves its proposal time and applying adds a separate event", () => {
  const createdAt = "2026-12-14T09:00:00Z";
  const updatedAt = "2026-12-14T10:00:00Z";
  const amendment = { createdAt, updatedAt, appliedRevision: null };
  expect(amendmentEvents(amendment)).toEqual([{ label: "Proposed", at: createdAt }]);
  expect(amendmentEvents({ ...amendment, appliedRevision: "revision" })).toEqual([
    { label: "Applied", at: updatedAt },
    { label: "Proposed", at: createdAt },
  ]);
});
