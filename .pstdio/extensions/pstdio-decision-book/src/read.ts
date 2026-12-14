import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { canonicalDecisions, decisionId } from "./decision-list";
import { type Book, operationIssues } from "./model";
import { readRecordGroups } from "./read-index";
import { digest, suggestionDigest } from "./records";
import { readRepository } from "./repository";

export const readBook = async (
  ctx: ExtensionContextBase,
  input: { workspaceId?: string; revision?: "working" | "accepted"; query?: string } = {},
) => {
  const snapshot = await readRepository(ctx, input.workspaceId, input.revision);
  const records = await readRecordGroups(ctx);
  const { suggestions: allSuggestions, findings: allFindings, reads, drafts } = records;
  const suggestions = allSuggestions
    .filter((item) => item.workspaceId === snapshot.workspaceId)
    .map((item) => ({
      ...item,
      digest: suggestionDigest(item),
      issues:
        snapshot.book && !item.appliedRevision && item.application?.afterDigest !== snapshot.digest
          ? operationIssues(snapshot.book, item.operations)
          : [],
      reviewed: item.reviewedDigest === suggestionDigest(item),
      unread: !reads.some((read) => read.id === item.id && read.digest === suggestionDigest(item)),
    }));
  const findings = allFindings
    .filter((item) => item.workspaceId === snapshot.workspaceId)
    .map((item) => ({ ...item, unread: !reads.some((read) => read.id === item.id && read.digest === digest(item)) }));
  const query = input.query?.trim().toLowerCase();
  const rules =
    snapshot.book?.rules.filter(
      (rule) => !query || `${rule.ref} ${rule.title} ${rule.statement}`.toLowerCase().includes(query),
    ) ?? [];
  return {
    workspaceId: snapshot.workspaceId,
    branch: snapshot.branch,
    target: snapshot.target,
    head: snapshot.head,
    revision: snapshot.revision,
    bookDigest: snapshot.digest,
    chapters: snapshot.book?.chapters ?? [],
    rules,
    retired: snapshot.book?.retired ?? [],
    exists: Boolean(snapshot.book),
    decisions: [
      ...(snapshot.revision === "accepted"
        ? []
        : records.decisions.filter(
            (item) =>
              item.workspaceId === snapshot.workspaceId &&
              (!query ||
                decisionId(item).toLowerCase().includes(query) ||
                JSON.stringify(item).toLowerCase().includes(query)),
          )),
      ...canonicalDecisions(snapshot.workspaceId, snapshot.book?.chapters ?? [], rules),
    ],
    suggestions,
    findings,
    drafts: drafts.filter((item) => item.workspaceId === snapshot.workspaceId),
    counts: {
      Findings: findings.filter((item) => !item.resolved && item.unread).length,
      Suggestions: suggestions.filter((item) => item.unread).length,
    },
  };
};
export type BookData = Awaited<ReturnType<typeof readBook>>;
export const requireBook = (book: Book | null) => {
  if (!book) throw new Error("Initialize or migrate a canonical repository book first.");
  return book;
};
