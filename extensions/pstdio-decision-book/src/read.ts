import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { canonicalDecisions, matches } from "./decision-list";
import { type Book, ideaRef, operationIssues } from "./model";
import { readRecordGroups } from "./read-index";
import { amendmentDigest } from "./records";
import { readRepository } from "./repository";

export const readBook = async (
  ctx: ExtensionContextBase,
  input: { workspaceId?: string; query?: string } = {},
) => {
  const snapshot = await readRepository(ctx, input.workspaceId);
  const records = await readRecordGroups(ctx, snapshot.book?.rules ?? [], snapshot.workspaceId);
  const { amendments: allAmendments, drafts } = records;
  const amendments = allAmendments
    .filter((item) => item.workspaceId === snapshot.workspaceId)
    .map((item) => ({
      ...item,
      digest: amendmentDigest(item),
      issues:
        snapshot.book && !item.appliedRevision && item.application?.afterDigest !== snapshot.digest
          ? operationIssues(snapshot.book, item.operations)
          : [],
      reviewed: item.reviewedDigest === amendmentDigest(item),
    }));
  const query = input.query?.trim().toLowerCase();
  const rules =
    snapshot.book?.rules.filter(
      (rule) => !query || [rule.ref, ideaRef(rule.ref), rule.title, rule.statement]
        .join(" ").toLowerCase().includes(query),
    ) ?? [];
  return {
    workspaceId: snapshot.workspaceId,
    bookDigest: snapshot.digest,
    chapters: snapshot.book?.chapters ?? [],
    rules,
    retired: snapshot.book?.retired ?? [],
    exists: Boolean(snapshot.book),
    decisions: [
      ...records.decisions.filter((item) => !query || matches(item, query) || JSON.stringify(item).toLowerCase().includes(query)),
      ...canonicalDecisions(snapshot.workspaceId, snapshot.book?.chapters ?? [], rules),
    ],
    reports: records.reports.filter((r) => r.workspaceId === snapshot.workspaceId),
    reviews: records.reviews.filter((review) => review.workspaceId === snapshot.workspaceId),
    amendments,
    drafts: drafts.filter((item) => item.workspaceId === snapshot.workspaceId),
  };
};
export type BookData = Awaited<ReturnType<typeof readBook>>;
export const requireBook = (book: Book | null) => {
  if (!book) throw new Error("Initialize the decision book first.");
  return book;
};
