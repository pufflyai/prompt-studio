import { decisionKind, decisionLabel, matchesId, searchText } from "./decision-list";
import type { Decision } from "./decisions";
import type { Guideline } from "./guidelines";
import { type Chapter, ideaRef, resolveRule, type Rule, ruleLabel } from "./model";
export const resourceSpecs = [
  { id: "idea", label: "Idea", plural: "Ideas", icon: "lightbulb" },
  { id: "decision", label: "Decision", plural: "Decisions", icon: "book-open-check" },
  { id: "rule", label: "Rule", plural: "Rules", icon: "list-checks" },
  { id: "chapter", label: "Chapter", plural: "Chapters", icon: "library" },
  { id: "guideline", label: "Guideline", plural: "Guidelines", icon: "scroll-text" },
] as const;
export type BookResourceType = (typeof resourceSpecs)[number]["id"];
interface ResourceData {
  decisions: Decision[];
  chapters: Chapter[];
  rules: Rule[];
  guidelines?: Guideline[];
}
const recordEntry = (data: ResourceData, row: Decision) => ({
  id: row.id,
  label: decisionLabel(row),
  text: searchText(row),
  chapter: row.canonical?.chapter ?? data.rules.find((r) => r.ref === row.proposal?.ref)?.chapter ?? 1,
});

// The storage ID survives approval and reopening. Existing links should follow it across both resource kinds.
export function resolveEntry(data: ResourceData, type: BookResourceType, id?: string) {
  if (!id) {
    return;
  }

  if (type === "idea" || type === "decision") {
    const row = data.decisions.find((item) => matchesId(item, id));
    if (!row) return;
    return recordEntry(data, row);
  }
  const key = type === "rule" ? resolveRule(data.rules, id)?.ref : id;
  return resourceEntries(data, type).find((entry) => entry.id === key);
}
export const resourceEntries = (data: ResourceData, type: BookResourceType) => {
  if (type === "idea" || type === "decision")
    return data.decisions.filter((row) => decisionKind(row) === type).map((row) => recordEntry(data, row));
  if (type === "rule")
    return data.rules.map((rule) => ({
      id: rule.ref,
      displayId: ruleLabel(rule),
      label: rule.title,
      text: `${rule.ref} ${ideaRef(rule.ref)} ${rule.statement}`,
      chapter: rule.chapter,
    }));
  if (type === "guideline")
    return (data.guidelines ?? []).map((guide) => ({
      id: guide.id,
      label: `${guide.number} ${guide.title}`,
      text: `${guide.when ?? ""} ${guide.content}`,
      chapter: 1,
    }));
  return data.chapters.map((chapter) => ({
    id: String(chapter.id),
    label: chapter.title,
    text: chapter.group,
    chapter: chapter.id,
  }));
};
export const resourceSelection = (
  data: ResourceData | undefined,
  resource: { type: string; id: string } | undefined,
  pageParams: Record<string, unknown>,
) => {
  const spec = resourceSpecs.find((item) => item.id === resource?.type);
  const entry = data && spec ? resolveEntry(data, spec.id, resource?.id) : undefined;
  return { chapter: entry?.chapter ?? Number(pageParams.chapter ?? 1) };
};
