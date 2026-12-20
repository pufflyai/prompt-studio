import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import type { Report } from "./conflicts";
import { canonicalDecisions, decisionId, descriptionOf, numberExisting, titleOf } from "./decision-list";
import { currentAlternative, type Decision } from "./decisions";
import { type Amendment, type Draft, digest, listEntries, listRecords } from "./records";
import { readRepository } from "./repository";

export const readRecordGroups = async (ctx: ExtensionContextBase) => {
  const [amendments, reports, decisions, drafts] = await Promise.all([
    listEntries<Amendment & { evidence?: unknown }>(ctx.storage, "suggestion"),
    listEntries<Report>(ctx.storage, "conflict"),
    listEntries<Decision>(ctx.storage, "decision"),
    listEntries<Draft>(ctx.storage, "draft"),
  ]);
  return {
    amendments: amendments.map(({ value: { evidence: _evidence, ...item } }) => item),
    reports: reports.map(({ value }) => value),
    decisions: numberExisting(decisions.map(({ value }) => value)),
    drafts: drafts.map(({ value, record }) => ({ ...value, revision: record.revision })),
  };
};

// Native navigation reads current identities without loading workspace controls.
export const readIndex = async (ctx: ExtensionContextBase) => {
  const [snapshot, decisions] = await Promise.all([
    readRepository(ctx),
    listRecords<Decision>(ctx.storage, "decision"),
  ]);
  const rules = snapshot.book?.rules ?? [];
  return {
    chapters: snapshot.book?.chapters ?? [],
    rules,
    decisions: [
      ...numberExisting(decisions).filter((item) => item.workspaceId === snapshot.workspaceId),
      ...canonicalDecisions(snapshot.workspaceId, snapshot.book?.chapters ?? [], rules),
    ],
  };
};

export function pendingDiscard(item: Decision) {
  const pending = item.pendingDiscard;
  if (!pending) return [];
  const local = { id: item.id, version: item.history.length, change: { type: pending.type } };
  const label = pending.type === "discard" ? "Discard" : "Discard alternative for";
  return [
    {
      id: `discard-${item.id}`,
      digest: digest([local, pending.at]),
      local,
      updatedAt: pending.at,
      title: `${label} ${decisionId(item)} · ${titleOf(item)}`,
      reason:
        pending.type === "discard"
          ? `Archive this entry and retain its history. ${descriptionOf(item) ?? ""}`
          : `Remove “${currentAlternative(item)}” and retain the current choice.`,
      operations: [],
      issues: [],
      appliedRevision: null,
    },
  ];
}
