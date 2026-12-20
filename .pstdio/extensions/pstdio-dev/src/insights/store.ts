import { projectRecordId } from "@pstdio/sdk/data";
import { type ExtensionContextBase, eventRef, savedViewsKind } from "@pstdio/sdk/extensions";
import type { FailureMode, Outcome, Remediation } from "./taxonomy";

export const extensionId = "pstdio.dev";
export const analysesChanged = eventRef<{ sessionIds: string[] }>({ extensionId, id: "insights.analyses-changed" });

export type Analysis = {
  kind: "analysis";
  sessionId: string;
  title: string;
  agent: string;
  model: string;
  status: string;
  exitCause: string;
  sessionCreatedAt: string;
  /** The session's updatedAt when it was scanned; a newer one means the analysis is stale. */
  sessionUpdatedAt: string;
  analyzedAt: string;
  userTurns: number;
  corrections: number;
  resumeNudges: number;
  toolCalls: number;
  toolFailures: number;
  toolDenied: number;
  outputTokens: number;
  durationMinutes: number;
  outcome: Outcome;
  /** Empty for successes and for failures nobody has classified yet. */
  failureMode: FailureMode | "";
  secondaryModes: FailureMode[];
  confidence: "low" | "medium" | "high";
  source: "heuristic" | "agent";
  needsReview: boolean;
  evidence: string;
  lesson: string;
  /** Lesson of an agent review that newer turns invalidated; kept until an agent classifies the session again. */
  earlierLesson?: string;
  remediation: Remediation | "";
  remediationTarget: string;
};

const indexedStrings = [
  "sessionId",
  "title",
  "agent",
  "model",
  "status",
  "sessionCreatedAt",
  "sessionUpdatedAt",
  "outcome",
  "failureMode",
  "confidence",
  "source",
  "evidence",
  "lesson",
  "remediation",
  "remediationTarget",
] as const;
const indexedNumbers = ["userTurns", "corrections", "toolCalls", "toolFailures", "durationMinutes"] as const;

export const insightKinds = {
  view: savedViewsKind,
  analysis: {
    upgrade: { prefix: "analysis:" },
    indexes: [{ orderBy: ["/sessionCreatedAt"] }],
    text: ["/title", "/evidence", "/lesson", "/earlierLesson", "/remediationTarget"],
  },
  reviewer: { upgrade: { prefix: "reviewer:" } },
};
const summaryFields = [...indexedStrings, ...indexedNumbers, "needsReview"] as const;

export type AnalysisRow = Pick<Analysis, (typeof indexedStrings)[number] | (typeof indexedNumbers)[number]> & {
  needsReview: boolean;
};

const recordKey = (ctx: ExtensionContextBase, sessionId: string) =>
  projectRecordId(ctx.storage.records.projectId, `analysis:${sessionId}`);
const reviewerKey = (ctx: ExtensionContextBase, sessionId: string) =>
  projectRecordId(ctx.storage.records.projectId, `reviewer:${sessionId}`);

/** Reads every analysis summary through the index, one bounded page at a time. */
export const listAnalysisRows = async (ctx: ExtensionContextBase, signal?: AbortSignal) => {
  const records = ctx.storage.records;
  const rows: AnalysisRow[] = [];
  let cursor: string | undefined;
  do {
    signal?.throwIfAborted();
    const page = await records.query({
      kind: "analysis",
      orderBy: "/sessionCreatedAt",
      desc: true,
      limit: 100,
      after: cursor,
    });
    for (const { value } of page.rows)
      rows.push(Object.fromEntries(summaryFields.map((field) => [field, value[field]])) as AnalysisRow);
    cursor = page.next ?? undefined;
  } while (cursor);
  return rows;
};

/** Reads stored analyses with the revision each was read at, so a later save can detect newer reviews. */
export const readAnalysisRecords = async (ctx: ExtensionContextBase, sessionIds: string[]) => {
  const storage = ctx.storage;
  const found = new Map<string, { analysis: Analysis; revision: string }>();
  for (let start = 0; start < sessionIds.length; start += 100) {
    const batch = sessionIds.slice(start, start + 100);
    const records = await storage.records.getMany(batch.map((id) => recordKey(ctx, id)));
    records.forEach((record, index) => {
      const value = record?.value;
      if (record?.kind !== "analysis" || value?.kind !== "analysis") return;
      const { hasEarlierLesson, ...analysis } = value;
      if (hasEarlierLesson === false) delete analysis.earlierLesson;
      found.set(batch[index]!, { analysis: analysis as Analysis, revision: record.at });
    });
  }
  return found;
};

export const readAnalyses = async (ctx: ExtensionContextBase, sessionIds: string[]) =>
  new Map([...(await readAnalysisRecords(ctx, sessionIds))].map(([id, { analysis }]) => [id, analysis]));

export const readAnalysis = async (ctx: ExtensionContextBase, sessionId: string) =>
  (await readAnalyses(ctx, [sessionId])).get(sessionId);

// Clearing a collaborative text field preserves its history. An empty earlier
// lesson can still mean an agent reviewed the session, so retain presence separately.
const analysisValue = (analysis: Analysis) => ({
  ...analysis,
  earlierLesson: analysis.earlierLesson ?? "",
  hasEarlierLesson: analysis.earlierLesson !== undefined,
});
export const saveAnalyses = async (ctx: ExtensionContextBase, analyses: Analysis[]) => {
  const storage = ctx.storage;
  for (let start = 0; start < analyses.length; start += 25) {
    const batch = analyses.slice(start, start + 25);
    const outcome = await storage.records.commit({
      operationId: crypto.randomUUID(),
      edits: batch.map((analysis) => ({
        kind: "analysis",
        id: recordKey(ctx, analysis.sessionId),
        replace: analysisValue(analysis),
      })),
    });
    if (outcome.state === "refused") throw new Error("Could not save session analyses.");
  }
  if (analyses.length) await ctx.events.emit(analysesChanged, { sessionIds: analyses.map((a) => a.sessionId) });
};

/**
 * Saves scan results without overwriting a verdict that `insights.classify` saved after the scan read the record.
 * A record read earlier saves only if unchanged; a record that did not exist saves only if it still does not.
 * Skipped sessions keep their newer value and are read again by the next scan.
 */
export const saveScannedAnalyses = async (
  ctx: ExtensionContextBase,
  analyses: Analysis[],
  observed: ReadonlyMap<string, { revision: string }>,
) => {
  const storage = ctx.storage;
  const saved: Analysis[] = [];
  for (const analysis of analyses) {
    const id = recordKey(ctx, analysis.sessionId);
    const revision = observed.get(analysis.sessionId)?.revision;
    const outcome = await storage.records.commit({
      operationId: crypto.randomUUID(),
      observed: revision,
      conditional: true,
      localGuards: [{ id, at: revision ?? null }],
      edits: [{ kind: "analysis", id, replace: analysisValue(analysis) }],
    });
    if (outcome.state === "refused") continue;
    saved.push(analysis);
  }
  if (saved.length) await ctx.events.emit(analysesChanged, { sessionIds: saved.map((a) => a.sessionId) });
  return saved.length;
};

/** Review sessions this extension started. Scans skip them so the reviewer does not grade itself. */
export const rememberReviewerSession = async (ctx: ExtensionContextBase, sessionId: string) => {
  const storage = ctx.storage;
  const outcome = await storage.records.commit({
    operationId: crypto.randomUUID(),
    edits: [{ kind: "reviewer", id: reviewerKey(ctx, sessionId), replace: { kind: "reviewer", sessionId } }],
  });
  if (outcome.state === "refused") throw new Error("Could not save the reviewer session.");
};

export const reviewerSessionIds = async (ctx: ExtensionContextBase, sessionIds: string[]) => {
  const storage = ctx.storage;
  const reviewers = new Set<string>();
  for (let start = 0; start < sessionIds.length; start += 100) {
    const batch = sessionIds.slice(start, start + 100);
    const records = await storage.records.getMany(batch.map((id) => reviewerKey(ctx, id)));
    records.forEach((record, index) => {
      if (record?.kind === "reviewer") reviewers.add(batch[index]!);
    });
  }
  return reviewers;
};
