import { expect, test } from "bun:test";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { createMemoryRecords } from "@pstdio/sdk/testing/bun";
import {
  type Analysis,
  insightKinds,
  listAnalysisRows,
  readAnalysisRecords,
  rememberReviewerSession,
  reviewerSessionIds,
  saveAnalyses,
  saveScannedAnalyses,
} from "./store";

function analysis(i: number): Analysis {
  const sessionCreatedAt = new Date(i * 1000).toISOString();
  return {
    kind: "analysis",
    sessionId: String(i),
    title: "Test",
    agent: "reviewer",
    model: "model",
    status: "done",
    exitCause: "",
    sessionCreatedAt,
    sessionUpdatedAt: sessionCreatedAt,
    analyzedAt: sessionCreatedAt,
    userTurns: 1,
    corrections: 0,
    resumeNudges: 0,
    toolCalls: 0,
    toolFailures: 0,
    toolDenied: 0,
    outputTokens: 0,
    durationMinutes: 1,
    outcome: "success",
    failureMode: "",
    secondaryModes: [],
    confidence: "low",
    source: "heuristic",
    needsReview: false,
    evidence: "",
    lesson: "",
    remediation: "",
    remediationTarget: "",
  };
}

test("a scan skips new and changed verdicts while saving unrelated sessions", async () => {
  const { storage, close } = createMemoryRecords({ kinds: insightKinds });
  try {
    const ctx = makeCommandContext({ storage, params: {} });
    const first = [analysis(1), analysis(2)];
    await saveAnalyses(ctx, first);
    const ids = ["1", "2", "3"];
    const before = await readAnalysisRecords(ctx, ids);
    const lesson = "文".repeat(400000);
    await saveAnalyses(
      ctx,
      [analysis(1), analysis(3)].map((item) => ({ ...item, source: "agent", lesson })),
    );
    const scans = ids.map((id) => ({ ...analysis(Number(id)), lesson: "scan" }));
    expect(await saveScannedAnalyses(ctx, scans, before)).toBe(1);
    const after = await readAnalysisRecords(ctx, ids);
    expect(ids.map((id) => after.get(id)?.analysis.lesson)).toEqual([lesson, "scan", lesson]);
  } finally {
    await close();
  }
});

test("summaries page in descending session order and exclude the reviewer marker", async () => {
  const { storage, close } = createMemoryRecords({ kinds: insightKinds });
  try {
    const ctx = makeCommandContext({ storage, params: {} });
    const items = Array.from({ length: 105 }, (_, i) => analysis(i));
    await saveAnalyses(ctx, items);
    await rememberReviewerSession(ctx, "104");
    const ids = items.map((item) => item.sessionId);
    expect(await reviewerSessionIds(ctx, ids)).toEqual(new Set(["104"]));
    expect((await readAnalysisRecords(ctx, ids)).size).toBe(105);
    const rows = await listAnalysisRows(ctx);
    expect(rows.map((row) => row.sessionId)).toEqual(ids.reverse());
    expect(rows[0]).not.toHaveProperty("secondaryModes");
  } finally {
    await close();
  }
});

test("classifying an invalidated verdict clears its earlier lesson", async () => {
  const { storage, close } = createMemoryRecords({ kinds: insightKinds });
  try {
    const ctx = makeCommandContext({ storage, params: {} });
    const invalidated = { ...analysis(7), needsReview: true, earlierLesson: "Prior feedback" };
    await saveAnalyses(ctx, [invalidated]);
    const verdict = { ...analysis(7), source: "agent" as const, lesson: "Corrected" };
    await saveAnalyses(ctx, [verdict]);
    const fresh = await readAnalysisRecords(ctx, ["7"]);
    expect(fresh.get("7")?.analysis).toEqual(verdict);
  } finally {
    await close();
  }
});
