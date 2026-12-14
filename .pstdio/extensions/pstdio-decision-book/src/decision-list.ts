import type { KanbanRendererListItem as ListItem } from "@pstdio/ui/kanban-renderer";
import { type Decision, normalizeDecision } from "./decisions";
import { type Chapter, chapterReference, type Rule } from "./model";
import type { Amendment } from "./records";

const storedNumber = (row: Decision) => (/^IDEA-\d+$/.test(row.id) ? Number(row.id.slice(5)) : row.serial);
export const nextId = (items: Decision[]) =>
  `IDEA-${String(items.reduce((max, row) => Math.max(max, storedNumber(row) ?? 0), items.length) + 1).padStart(3, "0")}`;
// Old records keep their storage keys. Assign their display numbers before filtering or grouping.
export function numberExisting(rows: Decision[]) {
  rows = rows.map(normalizeDecision);
  const old = rows
    .filter((row) => !storedNumber(row))
    .map((row) => row.id)
    .sort();
  const legacy = new Map(old.map((id, i) => [id, i + 1]));
  return rows.map((row) => (storedNumber(row) ? row : { ...row, serial: legacy.get(row.id) }));
}
export function decisionId(row: Decision, idea = row.stage !== "accepted") {
  if (row.canonical) return row.id;
  return `${idea ? "IDEA" : "D"}-${String(storedNumber(row) ?? 0).padStart(3, "0")}`;
}
export const auditOf = (item: Decision) => (item.history[0]?.type === "audit" ? item.history[0].source : undefined);
export const titleOf = (item: Decision) => item.proposal?.question ?? item.idea;
export const descriptionOf = (item: Decision) => item.proposal?.choice ?? item.description ?? auditOf(item)?.choice;
export const domainOf = (item: Decision) =>
  item.canonical?.domain ?? item.proposal?.domain ?? auditOf(item)?.domain ?? item.proposal?.category ?? "General";
export const lastActivity = (item: Decision) => item.history.at(-1)?.at ?? item.createdAt ?? "";
export const newest = (left: Decision, right: Decision) => lastActivity(right).localeCompare(lastActivity(left));
export function amendmentEvents(a: Pick<Amendment, "createdAt" | "updatedAt" | "appliedRevision">) {
  const events = [{ label: "Proposed", at: a.createdAt }];
  if (a.appliedRevision) events.unshift({ label: "Applied", at: a.updatedAt });
  return events;
}
export function hasAmendment(item: Decision, amendments: Amendment[]) {
  const p = item.proposal;
  if (!p?.conflict) return false;
  return amendments.some(
    (a) =>
      a.workspaceId === item.workspaceId &&
      a.operations.some(
        ({ before, after }) =>
          before?.ref === p.ref &&
          before.statement.includes(p.conflict) &&
          after?.statement === before.statement.replace(p.conflict, () => p.choice),
      ),
  );
}

export const searchText = (item: Decision) =>
  [
    decisionId(item),
    decisionId(item, true),
    titleOf(item),
    item.proposal?.alternative,
    item.proposal?.rationale,
    descriptionOf(item),
    domainOf(item),
    item.idea,
    JSON.stringify(item.history),
  ].join(" ");
export const matches = (item: Decision, query: string) =>
  !query || searchText(item).toLowerCase().includes(query.trim().toLowerCase());

// Project the versioned rules on every read so a branch change never leaves stale copies in local history.
export function canonicalDecisions(workspaceId: string, chapters: Chapter[], rules: Rule[]) {
  const domains = new Map(chapters.map((c) => [c.id, c]));
  return rules.map<Decision>((rule) => ({
    id: rule.ref,
    workspaceId,
    idea: rule.title,
    description: rule.statement,
    proposal: {
      question: rule.title,
      context: domains.get(rule.chapter)?.title ?? rule.section,
      category: "Behavior",
      choice: rule.statement,
      rationale: rule.rationale,
      alternative: rule.alternative,
      ref: rule.ref,
      conflict: "",
      canvas: "",
    },
    canonical: {
      chapter: rule.chapter,
      domain: domains.get(rule.chapter)?.title ?? rule.section,
      group: domains.get(rule.chapter)?.group ?? "Core",
      status: rule.status,
      governing: rule.governing,
    },
    stage: rule.status === "accepted" ? "accepted" : "idea",
    history: [],
  }));
}
export const decisionKind = (row: Decision) => (row.stage !== "accepted" ? ("idea" as const) : ("decision" as const));
export const decisionLabel = (row: Decision) => {
  const title = row.canonical ? `${row.canonical.domain} · ${titleOf(row)}` : titleOf(row);
  return `${decisionId(row)} ${title}`;
};

export function dayLabel(at: string, now = new Date()) {
  if (!at) return "Earlier";
  const date = new Date(at);
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const age = Math.round((day(now) - day(date)) / 86400000);
  if (age === 0) return "Today";
  if (age === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}
const numeric = new Intl.Collator("en", { numeric: true });
function hierarchyLabel(item: Decision) {
  const meta = item.canonical;
  if (!meta) return domainOf(item);
  const ref = chapterReference({ id: meta.chapter, title: meta.domain, group: meta.group });
  return `${meta.group} / ${ref} · ${meta.domain}`;
}
export function bookGroups(items: Decision[], mode: string, now = new Date()) {
  const groups = new Map<string, Decision[]>();
  for (const item of [...items].sort(newest)) {
    let label = domainOf(item);
    if (mode === "Hierarchy") label = hierarchyLabel(item);
    if (mode === "Date") label = dayLabel(lastActivity(item), now);
    const rows = groups.get(label) ?? [];
    rows.push(item);
    groups.set(label, rows);
  }
  const result = [...groups].map(([name, rows]) => {
    const area = mode === "Hierarchy" ? rows[0].canonical?.group : undefined;
    return { area, label: area ? name.slice(area.length + 3) : name, rows };
  });
  if (mode === "Hierarchy") {
    for (const { rows } of result) {
      rows.sort((a, b) => (a.canonical && b.canonical ? numeric.compare(a.id, b.id) : newest(a, b)));
    }
    return result.sort((a, b) => numeric.compare(a.area ?? "", b.area ?? "") || numeric.compare(a.label, b.label));
  }
  return mode === "Domain" ? result.sort((a, b) => a.label.localeCompare(b.label)) : result;
}
// Passive updates still advance the command version, but should not reset review feedback.
export const cardKey = (row: Decision) =>
  `${row.id}:${row.history.filter((event) => !["priority", "keep", "discard-alternative"].includes(event.type)).length}`;

export function decisionTree(
  groups: ReturnType<typeof bookGroups>,
  render: (row: Decision) => ListItem,
  reveal: boolean,
) {
  const items: ListItem[] = [];
  const expanded: Record<string, boolean> = {};
  for (const { area, label, rows } of groups) {
    const id = JSON.stringify([area, label]);
    const chapter = { id, title: label, countBadge: rows.length, isGroup: true, children: rows.map(render) };
    expanded[id] = reveal || !area || !items.length;
    if (!area) items.push(chapter);
    else {
      let parent = items.find((item) => item.id === area);
      if (!parent) {
        parent = { id: area, title: area, countBadge: 0, isGroup: true, children: [] };
        items.push(parent);
      }
      parent.countBadge! += rows.length;
      parent.children!.push(chapter);
    }
  }
  return { items, expanded };
}
