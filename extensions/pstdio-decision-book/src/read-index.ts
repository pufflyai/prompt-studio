import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import type { Report } from "./conflicts";
import { canonicalDecisions } from "./decision-list";
import type { Decision } from "./decisions";
import { readGuidelines } from "./guidelines";
import { checkUniqueIds } from "./identities";
import type { Rule } from "./model";
import type { Amendment, Draft } from "./records";
import { readRepository } from "./repository";
import type { Review } from "./reviews";

export const readRecordGroups = async (ctx: ExtensionContextBase, rules: Rule[], workspaceId: string) => {
  const records = (await ctx.storage.records.list()).filter((record) => !record.deleted);
  const values = <T>(kind: string) =>
    records
      .filter((record) => (record.value as unknown as { kind: string }).kind === kind)
      .map((record) => (record.value as unknown as { value: T }).value);
  const decisions = values<Decision>("decision").filter((item) => item.workspaceId === workspaceId);
  checkUniqueIds(decisions, rules.map((rule) => rule.ref));
  return {
    amendments: values<Amendment>("amendment"),
    reports: values<Report>("conflict"),
    reviews: values<Review>("review"),
    decisions,
    drafts: records.flatMap<Draft>((record) => {
      const value = record.value as unknown as { kind: string; value: Draft };
      return value.kind === "draft" ? [{ ...value.value, revision: record.revision }] : [];
    }),
  };
};

// Native navigation reads current identities without loading workspace controls.
export const readIndex = async (ctx: ExtensionContextBase) => {
  const snapshot = await readRepository(ctx);
  const rules = snapshot.book?.rules ?? [];
  const records = await readRecordGroups(ctx, rules, snapshot.workspaceId);
  return {
    chapters: snapshot.book?.chapters ?? [],
    guidelines: await readGuidelines(snapshot.root),
    rules,
    decisions: [
      ...records.decisions,
      ...canonicalDecisions(snapshot.workspaceId, snapshot.book?.chapters ?? [], rules),
    ],
  };
};
