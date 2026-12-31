import { expect, test } from "bun:test";
import {
  bookGroups,
  canonicalDecisions,
  cardKey,
  decisionId,
  decisionTree,
  expandedGroups,
  listLayout,
} from "./decision-list";
import { advance, capture, precedents, proposalSchema, queue } from "./decisions";
import { tabExample } from "./tabs.fixture";
import { amendmentEvents } from "./history";
import { bookFixture } from "./model.fixture";

const proposed = tabExample("D-104", "w");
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
test("ideas start flat and creation order ignores later edits and acceptance, with missing dates last", () => {
  const { rules, chapters } = bookFixture();
  const early = "2026-01-01T10:00:00.000Z";
  const late = "2026-01-02T10:00:00.000Z";
  const [first, second, undated] = canonicalDecisions("w", chapters, [
    { ...rules[0], ref: "D-011", proposedAt: early, acceptedAt: "2026-01-05T00:00:00.000Z" },
    { ...rules[0], ref: "D-002", proposedAt: late },
    { ...rules[0], ref: "D-003" },
  ]);
  const local = { ...accepted, createdAt: "2026-01-01T12:00:00.000Z" };
  const rows = [undated, local, first, second];
  const desc = { attributeId: "createdAt", direction: "desc" } as const;
  const asc = { ...desc, direction: "asc" } as const;
  expect(listLayout(rows).groups).toEqual([]);
  expect(listLayout(rows, "None", desc).rows).toEqual([second, local, first, undated]);
  expect(listLayout(rows, "None", asc).rows).toEqual([first, local, second, undated]);
  expect(listLayout([first, second], "None", { ...desc, attributeId: "activity" }).rows).toEqual([first, second]);
  for (const mode of ["Hierarchy", "Domain", "Date"] as const) {
    const { groups } = listLayout([undated, first, second], mode, desc);
    expect(groups.flatMap((group) => group.rows)).toEqual([second, first, undated]);
  }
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
test("a pending review keeps its draft across unrelated book edits and resets for revised questions", () => {
  const { chapters, rules } = bookFixture();
  const rule = { ...rules[0], status: "proposed" as const };
  const [item] = canonicalDecisions("w", chapters, [rule]);
  const review = { id: "r", at: "2026-01-01T10:00:00.000Z" };
  const key = cardKey(item, { snapshotKey: "first", rules: [rule], review });
  const next = { snapshotKey: "second", rules: [rule, rules[1]], review };
  expect(cardKey(item, next)).toBe(key);
  expect(cardKey(item, { ...next, rules: [{ ...rule, statement: "Revised" }] })).not.toBe(key);
  expect(cardKey(item, { ...next, review: { ...review, at: "2026-01-01T11:00:00.000Z" } })).not.toBe(key);
  expect(cardKey(proposed, next)).toBe(cardKey(proposed, { ...next, snapshotKey: "third" }));
});

test("a proposal requires context, supports several rules and can omit tradeoffs and alternatives", () => {
  const proposal = { ...proposed.proposal!, refs: ["D-011"], rationale: undefined, alternative: undefined };
  expect(proposalSchema.safeParse({ ...proposal, context: "" }).success).toBe(false);
  const minimal = proposalSchema.parse(proposal);
  const row = advance(capture("D-001", "w", "Tabs"), { type: "propose", proposal: minimal });
  expect(precedents([row], "D-011")).toHaveLength(1);
  expect(precedents([row], minimal.ref)).toHaveLength(1);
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
    ["D-011", "accepted"],
  ]);
  expect(queue(items, "Ideas", true)).toEqual([items[1]]);
  expect(decisionId(items[1])).toBe("IDEA-012");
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
    { ...rules[0], ref: "D-001" },
    { ...rules[0], ref: "D-100", chapter: 10 },
    { ...rules[0], ref: "D-1010", chapter: 2, level: 3, governing: ["D-102", "D-003"] },
    { ...rules[0], ref: "D-102", chapter: 2 },
  ]);
  const groups = bookGroups(items, "Hierarchy");
  expect(groups.map((group) => group.rows.map((item) => item.id))).toEqual([
    ["D-102", "D-1010"],
    ["D-100"],
    ["D-001"],
  ]);
  expect(groups.map((g) => g.area)).toEqual(["Core", "Core", "Extensions"]);
  expect(groups[0].label).toBe("Workspaces");
  const render = (row: typeof accepted) => ({ id: row.id, title: row.idea });
  const { items: tree, expanded } = decisionTree(groups, render);
  expect(tree.map((g) => [g.title, g.countBadge])).toEqual([
    ["Core", 3],
    ["Extensions", 1],
  ]);
  const [first, second] = tree[0].children!;
  expect(first.children?.map((row) => row.id)).toEqual(["D-102", "D-1010"]);
  expect(expanded[first.id]).toBe(true);
  expect(expanded[second.id]).toBe(true);
  const ids = tree.flatMap((area) => [area.id, ...area.children!.map((chapter) => chapter.id)]).sort();
  const collapsed = expandedGroups(groups, false);
  expect(Object.keys(collapsed).sort()).toEqual(ids);
  expect(Object.values(collapsed).some(Boolean)).toBe(false);
  expect(decisionTree(bookGroups([accepted], "Domain"), render).items[0].children?.[0].id).toBe(accepted.id);
  expect(groups[0].rows[1].canonical).toMatchObject({ governing: ["D-102", "D-003"] });
});

test("the same domain in two groups stays separate only in the hierarchy", () => {
  const first = advance(accepted, { type: "group", group: "Extensions" });
  const second = advance({ ...accepted, id: "D-105" }, { type: "group", group: "Workbench" });
  const rows = [first, second];
  const groups = bookGroups(rows, "Hierarchy");
  const { items } = decisionTree(groups, (row) => ({ id: row.id, title: row.idea }));
  expect(items.map((area) => [area.title, area.children?.[0].title, area.countBadge])).toEqual([
    ["Extensions", "Navigation", 1],
    ["Workbench", "Navigation", 1],
  ]);
  expect(bookGroups(rows, "Domain")).toHaveLength(1);
  expect(cardKey(second)).toEqual(cardKey({ ...accepted, id: second.id }));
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
  const amendment = { id: "a", title: "T", reason: "R", createdAt, updatedAt, appliedRevision: null };
  const proposal = { key: "a:proposed", text: "Proposed · T", at: createdAt, detail: "R" };
  expect(amendmentEvents(amendment)).toEqual([proposal]);
  expect(amendmentEvents({ ...amendment, appliedRevision: "revision" })).toEqual([
    { key: "a:applied", text: "Applied · T", at: updatedAt },
    proposal,
  ]);
});

test("equally titled chapters keep independent groups and collapse state without displaying their numbers", () => {
  const { rules } = bookFixture();
  const chapters = [8, 2].map((id) => ({ id, title: "Mission", group: "Core" as const }));
  const items = canonicalDecisions("w", chapters, [
    { ...rules[0], ref: "D-001", chapter: 8 },
    { ...rules[1], ref: "D-002", chapter: 2 },
  ]);
  const groups = bookGroups(items, "Hierarchy");
  const tree = decisionTree(groups, (row) => ({ id: row.id, title: row.idea }));
  const entries = tree.items[0].children!;
  expect(entries.map((entry) => [entry.title, entry.children?.[0].id])).toEqual([
    ["Mission", "D-002"],
    ["Mission", "D-001"],
  ]);
  expect(entries[0].id).not.toBe(entries[1].id);
  expect(tree.expanded[JSON.stringify(["Core", "8 · Mission"])]).toBe(true);
});
