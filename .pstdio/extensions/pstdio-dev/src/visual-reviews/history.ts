import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import type { catalog, Submission } from "./reviews";
import { type Decision, decisionEvent, historyLimit, type Review, type ReviewEvent } from "./types";

type SavedDecision = Decision & { at?: string };
type RecordValue = SavedDecision & { previous?: SavedDecision[] };
type Snapshot = ReturnType<typeof snapshot>;

export const key = (fingerprint: string) => `visual-review:${fingerprint}`;

export const snapshot = (record: { revision: string; exists: boolean; deleted?: boolean; value?: unknown }) => {
  if (!record.exists || record.deleted) return { revision: record.revision, decision: null, decisions: [] };
  const { previous = [], ...latest } = record.value as RecordValue;
  const decision: Decision =
    latest.status === "approved" ? { status: "approved" } : { status: latest.status, comment: latest.comment };
  return { revision: record.revision, decision, decisions: [latest, ...previous.slice(0, historyLimit - 1)] };
};

const activity = (submissions: Submission[], saved: Map<string, Snapshot>) => {
  const events: ReviewEvent[] = [];
  const beforeWindow: ReviewEvent[] = [];
  // A rollback can submit the same evidence twice. Show each decision just once.
  const remaining = new Map<string, SavedDecision[]>();
  const oldest = new Map(submissions.map((item, index) => [item.fingerprint, index]));
  for (const [index, item] of submissions.entries()) {
    const { source, at, changes, fingerprint } = item;
    const decisions = remaining.get(fingerprint) ?? saved.get(fingerprint)!.decisions;
    const repeated = oldest.get(fingerprint) !== index;
    const earlier: SavedDecision[] = [];
    for (const decision of decisions) {
      if (at && (!decision.at || decision.at < at)) {
        // The original submission may already have aged out of the gallery.
        if (repeated) earlier.push(decision);
        else beforeWindow.push(decisionEvent(decision, source, decision.at));
      } else {
        events.push(decisionEvent(decision, source, decision.at));
      }
    }
    remaining.set(fingerprint, earlier);
    events.push({
      kind: item.updated ? "updated" : "submitted",
      at,
      source,
      changes,
    });
  }
  beforeWindow.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  return events.concat(beforeWindow);
};

const priority = (row: Review) => {
  if (row.decision?.status === "changes-requested") return 2;
  if (row.decision) return row.decision.status === "approved" ? 4 : 3;
  return row.activity[0]?.kind === "updated" ? 0 : 1;
};

export const listReviews = async (ctx: ExtensionContextBase, rows: ReturnType<typeof catalog>) => {
  const { records } = ctx.storage.scope({ type: "project" });
  const fingerprints = [...new Set(rows.flatMap((row) => row.submissions.map((item) => item.fingerprint)))];
  const saved = new Map<string, Snapshot>();
  for (let i = 0; i < fingerprints.length; i += 100) {
    const batch = fingerprints.slice(i, i + 100);
    const result = await records.readMany(batch.map((id) => records.id(key(id))));
    for (const [index, record] of result.entries()) saved.set(batch[index]!, snapshot(record));
  }
  return rows
    .map(({ preview, submissions, ...row }) => {
      const { revision, decision } = saved.get(row.fingerprint)!;
      return {
        ...row,
        previewExpiresAt: preview?.expiresAt,
        revision,
        decision,
        activity: activity(submissions, saved),
      };
    })
    .sort((a, b) => priority(a) - priority(b));
};
