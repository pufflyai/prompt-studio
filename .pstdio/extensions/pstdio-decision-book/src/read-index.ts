import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import type { Report } from "./conflicts";
import { canonicalDecisions, numberExisting } from "./decision-list";
import type { Decision } from "./decisions";
import type { Amendment, Draft } from "./records";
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
