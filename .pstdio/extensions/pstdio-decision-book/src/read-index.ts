import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import type { Report } from "./conflicts";
import { canonicalDecisions, decisionId, descriptionOf, numberExisting, titleOf } from "./decision-list";
import { currentAlternative, type Decision } from "./decisions";
import { type Amendment, type Draft, digest } from "./records";
import { readRepository } from "./repository";

export const readRecordGroups = async (ctx: ExtensionContextBase) => {
  const records = (await ctx.storage.records.list()).filter((record) => !record.deleted);
  const values = <T>(kind: string) =>
    records
      .filter((record) => (record.value as unknown as { kind: string }).kind === kind)
      .map((record) => (record.value as unknown as { value: T }).value);
  return {
    // Keep the original storage key so pending rule changes and submission proofs survive the upgrade.
    amendments: values<Amendment & { evidence?: unknown }>("suggestion").map(
      ({ evidence: _evidence, ...item }) => item,
    ),
    reports: values<Report>("conflict"),
    decisions: numberExisting(values<Decision>("decision")),
    drafts: records.flatMap<Draft>((record) => {
      const value = record.value as unknown as { kind: string; value: Draft };
      return value.kind === "draft" ? [{ ...value.value, revision: record.revision }] : [];
    }),
  };
};

// Native navigation reads current identities without loading workspace controls.
export const readIndex = async (ctx: ExtensionContextBase) => {
  const [snapshot, records] = await Promise.all([readRepository(ctx), readRecordGroups(ctx)]);
  const rules = snapshot.book?.rules ?? [];
  return {
    chapters: snapshot.book?.chapters ?? [],
    rules,
    decisions: [
      ...records.decisions.filter((item) => item.workspaceId === snapshot.workspaceId),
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
