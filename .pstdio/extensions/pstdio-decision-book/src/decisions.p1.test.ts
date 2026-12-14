import { expect, test } from "bun:test";
import { auditKey, auditSchema } from "./audit";
import { advance, type Change, capture, normalizeDecision, precedents, queue, tabProposal } from "./decisions";
import { visibleTabs } from "./visible-tabs";

test("the selected tab stays visible without stealing the overflow slot", () => {
  expect(visibleTabs(700, 5, 4)).toEqual([0, 1, 2, 3, 4]);
  expect(visibleTabs(280, 5, 4)).toEqual([0, 1, 4]);
  expect(visibleTabs(130, 5, 3)).toEqual([3]);
  expect(visibleTabs(0, 5, 3)).toEqual([]);
});

const idea = capture("one", "workspace", "Make tabs fit");
const act = (c: Change) => advance(idea, c);
test("changes to visual systems need a Canvas and an explicit review", () => {
  expect(() => act({ type: "propose", proposal: { ...tabProposal, canvas: "" } })).toThrow(/Canvas/);
  const item = act({ type: "propose", proposal: tabProposal });
  expect(queue([item], "Conflicts")).toHaveLength(0);
  expect(() => advance(item, { type: "approve", feedback: "Fits" })).toThrow(/Canvas/);
  expect(() => advance(item, { type: "approve", feedback: "Fits", preview: "a" })).toThrow(/conflict/);
  const selected = advance(item, { type: "approve", feedback: "Fits", preview: "a", replace: true });
  expect(selected.stage).toBe("accepted");
  expect(queue([selected], "Ideas")).toHaveLength(0);
  expect(() => advance(selected, { type: "verify", feedback: "ok", preview: "a" })).toThrow();
  const test = advance(selected, {
    type: "submit",
    evidence: "At 280px, the fifth tab is visible",
    revision: "build-123",
  });
  expect(queue([test], "Ideas")).toHaveLength(0);
  expect(() => advance(test, { type: "verify", feedback: "good", preview: "b" })).toThrow(/changed/);
  const retry = advance(test, { type: "fix", feedback: "Long names clip" });
  expect(retry.stage).toBe("accepted");
  expect(retry.history.at(-1)?.feedback).toBe("Long names clip");
  const verified = advance(test, { type: "verify", feedback: "No scrolling", preview: "a" });
  expect(advance(verified, { type: "retire", feedback: "Superseded" }).stage).toBe("discarded");
});

test("reopening retains the rejected choice, alternatives and correction", () => {
  const proposal = act({ type: "propose", proposal: tabProposal });
  const rejected = advance(proposal, { type: "reject", feedback: "Keep the old behavior" });
  const again = advance(rejected, { type: "reopen" });
  expect(again.stage).toBe("idea");
  expect(again.history[0].proposal).toEqual(tabProposal);
  expect(again.history[1].feedback).toBe("Keep the old behavior");
});

test("the same rule brings back prior feedback and competing replacements", () => {
  const proposal = act({ type: "propose", proposal: tabProposal });
  const prior = advance(proposal, { type: "reject", feedback: "Keep the editor accessible" });
  const other = advance(capture("two", "workspace", "Alternative"), {
    type: "propose",
    proposal: { ...tabProposal, choice: "Wrap tabs" },
  });
  const lessons = precedents([prior, other], tabProposal.ref);
  expect(lessons.map((row) => row.correction)).toContain("Keep the editor accessible");
  expect(lessons.map((row) => row.choice)).toContain("Wrap tabs");
  expect(precedents([prior], "RB 1.A.1")).toHaveLength(0);
});

test("an amended audit entry needs its own verdict even if the question is unchanged", () => {
  const record = auditSchema.parse({
    ticket: "PS-1",
    commit: "a".repeat(40),
    title: "Tabs?",
    choice: "Shrink",
    rationale: "Fit",
    alternative: "Scroll",
    ref: "RB 4.A.5",
    assessment: "gap",
    approval: "before",
    evidence: "Screenshot",
  });
  for (const verdict of ["change", "agree", "delegate"] as const) {
    const row = act({ type: "audit", source: record, verdict, feedback: "Keep all tabs visible" });
    const expected = verdict === "agree" ? "accepted" : "idea";
    expect(row.stage).toBe(expected);
    expect(normalizeDecision({ ...row, stage: "audited" as never }).stage).toBe(expected);
    expect(advance(advance(row, { type: "discard" }), { type: "restore" }).stage).toBe(expected);
  }
  const rule = advance(capture(record.ref, "workspace", "Keep the tabs visible"), { type: "approve" });
  const mismatch = act({
    type: "audit",
    source: { ...record, assessment: "conflict" },
    verdict: "change",
    feedback: "Keep all tabs visible",
  });
  const correction = advance(mismatch, { type: "propose", proposal: { ...tabProposal, conflict: "" } });
  const accepted = advance(correction, { type: "approve", preview: "ready" });
  const submitted = advance(accepted, { type: "submit", revision: "2", evidence: "All visible" });
  expect(queue([rule, submitted], "Conflicts")).toEqual([rule]);
  expect(queue([rule, advance(submitted, { type: "verify", preview: "ready" })], "Conflicts")).toEqual([]);
  expect(auditSchema.safeParse({ ...record, domain: "a".repeat(81) }).success).toBe(false);
  expect(auditKey(record)).not.toBe(auditKey({ ...record, evidence: "Revised" }));
  expect(auditKey(record)).toBe(auditKey({ ...record }));
});
test("feedback remains with the reviewed proposal after refinement", () => {
  const proposal = act({ type: "propose", proposal: tabProposal });
  const rejected = advance(proposal, { type: "reject", feedback: "Keep tabs visible" });
  const again = advance(advance(rejected, { type: "reopen" }), {
    type: "propose",
    proposal: { ...tabProposal, ref: "RB 4.A.4", choice: "A new choice" },
  });
  expect(precedents([again], tabProposal.ref)[0]?.correction).toBe("Keep tabs visible");
  expect(precedents([again], "RB 4.A.4")[0]?.correction).toBeUndefined();
});
test("reopening withdraws the previous local preference without erasing its feedback", () => {
  const proposal = act({ type: "propose", proposal: tabProposal });
  const approved = advance(proposal, { type: "approve", preview: "a", replace: true, feedback: "Keep the tab order" });
  const reopened = advance(approved, { type: "reopen" });
  const again = advance(reopened, { type: "approve", preview: "b", replace: true });
  const restored = advance(advance(again, { type: "discard" }), { type: "restore" });
  expect(precedents([restored], tabProposal.ref)[0].state).toBe("approve");
  expect(precedents([reopened], tabProposal.ref)[0]).toMatchObject({
    state: "reopened",
    correction: "Keep the tab order",
  });
});

test("keeping the rule closes the conflict and preserves the explanation", () => {
  const proposal = act({ type: "propose", proposal: tabProposal });
  const kept = advance(proposal, { type: "reject", feedback: "Keep the existing tab order." });
  expect(queue([kept], "Conflicts")).toHaveLength(0);
  expect(queue([kept], "Ideas")).toHaveLength(0);
  expect(precedents([kept], tabProposal.ref)[0].correction).toBe("Keep the existing tab order.");
});
test("only explicit conflict resolution can draft an amendment", () => {
  const plain = act({ type: "propose", proposal: { ...tabProposal, conflict: "" } });
  expect(() => advance(plain, { type: "approve", preview: "example", replace: true, draftAmendment: true })).toThrow(
    /conflict/,
  );
});

test("discard hides drafts and proposals, retaining the original identity, stage and history on restore", () => {
  const proposal = act({ type: "propose", proposal: tabProposal });
  for (const row of [idea, proposal]) {
    const discarded = advance(row, { type: "discard" });
    expect(discarded.stage).toBe("discarded");
    expect(queue([discarded], "Ideas")).toEqual([]);
    expect(queue([discarded], "Ideas", true)).toEqual([discarded]);
    expect(queue([discarded], "Conflicts")).toEqual([]);
    expect(queue([discarded], "Decisions", true)).toEqual([]);
    expect(() => advance(discarded, { type: "discard" })).toThrow();
    const restored = advance(discarded, { type: "restore" });
    expect(restored.id).toBe(row.id);
    expect(restored.stage).toBe(row.stage);
    expect(restored.proposal).toEqual(row.proposal);
    expect(restored.history.map((e) => e.type)).toEqual([...row.history.map((e) => e.type), "discard", "restore"]);
  }
  const approved = advance(proposal, { type: "approve", preview: "v1", replace: true });
  const restored = advance(advance(approved, { type: "discard" }), { type: "restore" });
  expect(restored.stage).toBe("accepted");
  expect(precedents([restored], tabProposal.ref)).toEqual(precedents([approved], tabProposal.ref));
  expect(() => advance(idea, { type: "restore" })).toThrow();
});

test("an idea can be accepted without extra workflow stages", () => {
  const accepted = act({ type: "approve" });
  expect(queue([idea, accepted], "Decisions")).toEqual([accepted]);
  expect(queue([idea, accepted], "Ideas")).toEqual([idea]);
});

test("only accepted disagreements and implementation mismatches enter Conflicts", () => {
  const subject = act({ type: "propose", proposal: tabProposal });
  const target = {
    ...idea,
    id: tabProposal.ref,
    stage: "accepted" as const,
    canonical: { chapter: 4, domain: "UI", group: "Core" as const, status: "accepted" as const, governing: [] },
    proposal: { ...tabProposal, choice: tabProposal.conflict, conflict: "" },
  };
  const choice = advance(subject, { type: "approve", preview: "ready", replace: true });
  expect(queue([target, subject], "Conflicts")).toEqual([]);
  expect(queue([target, choice], "Conflicts")).toEqual([choice]);
  const shorter = { ...choice, proposal: { ...tabProposal, choice: "Keep tabs in one scrollable row" } };
  expect(queue([target, shorter], "Conflicts")).toEqual([shorter]);
  expect(
    queue([{ ...target, proposal: { ...target.proposal, choice: tabProposal.choice } }, choice], "Conflicts"),
  ).toEqual([]);
  const submission = advance(choice, { type: "submit", revision: "1", evidence: "Screenshot" });
  const mismatch = advance(submission, { type: "fix", feedback: "Tab is missing" });
  expect(queue([mismatch], "Conflicts")).toEqual([mismatch]);
  const fixed = advance(mismatch, { type: "submit", revision: "2", evidence: "Tab visible" });
  expect(queue([advance(fixed, { type: "verify", preview: "ready" })], "Conflicts")).toEqual([]);
});
