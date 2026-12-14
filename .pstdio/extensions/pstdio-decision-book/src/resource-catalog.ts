import { decisionKind, decisionLabel, searchText } from "./decision-list";
import type { Decision } from "./decisions";
import { type Chapter, chapterReference, type Rule } from "./model";
export const resourceSpecs = [
  { id: "idea", label: "Idea", plural: "Ideas", icon: "lightbulb" },
  { id: "decision", label: "Decision", plural: "Decisions", icon: "book-open-check" },
  { id: "requirement", label: "Rule", plural: "Rules", icon: "list-checks" },
  { id: "chapter", label: "Chapter", plural: "Chapters", icon: "library" },
] as const;
export type BookResourceType = (typeof resourceSpecs)[number]["id"];
interface ResourceData {
  decisions: Decision[];
  chapters: Chapter[];
  rules: Rule[];
}
const recordEntry = (data: ResourceData, row: Decision) => ({
  id: row.id,
  label: decisionLabel(row),
  text: searchText(row),
  chapter: row.canonical?.chapter ?? data.rules.find((r) => r.ref === row.proposal?.ref)?.chapter ?? 1,
});

// The storage ID survives approval and reopening. Existing links should follow it across both resource kinds.
export function resolveEntry(data: ResourceData, type: BookResourceType, id?: string) {
  if (type === "idea" || type === "decision") {
    const row = data.decisions.find((item) => item.id === id);
    if (!row || (type === "idea" && row.canonical)) return;
    return recordEntry(data, row);
  }
  return resourceEntries(data, type).find((entry) => entry.id === id);
}
export const resourceEntries = (data: ResourceData, type: BookResourceType) => {
  if (type === "idea" || type === "decision")
    return data.decisions.filter((row) => decisionKind(row) === type).map((row) => recordEntry(data, row));
  if (type === "requirement")
    return data.rules.map((rule) => ({
      id: rule.ref,
      label: rule.title,
      text: `${rule.ref} ${rule.statement}`,
      chapter: rule.chapter,
    }));
  return data.chapters.map((chapter) => ({
    id: String(chapter.id),
    label: `${chapterReference(chapter)} ${chapter.title}`,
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
