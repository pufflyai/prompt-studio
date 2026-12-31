import type { ViewSort } from "@pstdio/ui/collection-view";
import type { KanbanRendererListItem as ListItem } from "@pstdio/ui/kanban-renderer";
import type { Decision } from "./decisions";
import { bookGroupSchema, type Chapter, ideaRef, type Rule, stableRef } from "./model";

export const decisionId = (row: Decision) => row.stage === "accepted" ? row.id : ideaRef(row.id);
export const categoryOf = (item: Decision) => item.canonical?.group ?? item.group;
export const displayFields = (row: Decision) => ({
  displayId: decisionId(row),
  category: categoryOf(row) ?? "Unassigned",
});
export const matchesId = (item: Decision, id: string) => item.id === stableRef(id);
export const auditOf = (item: Decision) => (item.history[0]?.type === "audit" ? item.history[0].source : undefined);
export const titleOf = (item: Decision) => item.proposal?.question ?? item.idea;
export const descriptionOf = (item: Decision) => item.proposal?.choice ?? item.description ?? auditOf(item)?.choice;
export const domainOf = (item: Decision) =>
  item.canonical?.domain ?? item.proposal?.domain ?? auditOf(item)?.domain ?? item.proposal?.category ?? "General";
export const lastActivity = (item: Decision) => {
  const { acceptedAt, proposedAt } = item.canonical ?? {};
  return item.history.at(-1)?.at ?? acceptedAt ?? proposedAt ?? item.createdAt ?? "";
};
export const newest = (left: Decision, right: Decision) => lastActivity(right).localeCompare(lastActivity(left));
export const searchText = (item: Decision) =>
  [
    item.id,
    ideaRef(item.id),
    categoryOf(item),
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

// Project the versioned rules on every read so an edited book never leaves stale copies in local history.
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
      proposedAt: rule.proposedAt,
      acceptedAt: rule.acceptedAt,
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
export const decisionGroups = ["Hierarchy", "Domain", "Date"] as const;
export type DecisionGrouping = (typeof decisionGroups)[number];
export type Grouping = DecisionGrouping | "None";
export const createdAt = (item: Decision) => item.canonical?.proposedAt ?? item.createdAt ?? "";
export const dateFor = (sort?: ViewSort) => (sort?.attributeId === "createdAt" ? createdAt : lastActivity);

function compareDates(sort?: ViewSort) {
  if (!sort) {
    return newest;
  }
  const date = dateFor(sort);
  return (a: Decision, b: Decision) => {
    const left = date(a);
    const right = date(b);
    if (!left || !right) {
      return Number(!left) - Number(!right) || newest(a, b);
    }
    const difference = Date.parse(left) - Date.parse(right);
    return (sort.direction === "asc" ? difference : -difference) || newest(a, b);
  };
}

export function listLayout(items: Decision[], mode: Grouping = "None", sort?: ViewSort) {
  if (mode === "None") {
    return { rows: [...items].sort(compareDates(sort)), groups: [] };
  }
  return { rows: [], groups: bookGroups(items, mode, new Date(), sort) };
}

interface DecisionGroup {
  area?: Chapter["group"];
  chapter?: number;
  label: string;
  rows: Decision[];
}
// Keep the chapter number in the saved expansion key, separate from the heading.
const groupId = ({ area, chapter, label }: Omit<DecisionGroup, "rows">) =>
  JSON.stringify([area, chapter === undefined ? label : `${chapter} · ${label}`]);

export function bookGroups(items: Decision[], mode: DecisionGrouping, now = new Date(), sort?: ViewSort) {
  const date = dateFor(sort);
  const groups = new Map<string, DecisionGroup>();
  for (const item of [...items].sort(compareDates(sort))) {
    const area = mode === "Hierarchy" ? categoryOf(item) : undefined;
    const chapter = mode === "Hierarchy" ? item.canonical?.chapter : undefined;
    const label = mode === "Date" ? dayLabel(date(item), now) : domainOf(item);
    const id = groupId({ area, chapter, label });
    const group = groups.get(id) ?? { area, chapter, label, rows: [] };
    group.rows.push(item);
    groups.set(id, group);
  }
  const result = [...groups.values()];
  if (mode === "Hierarchy") {
    if (!sort) {
      for (const { rows } of result) {
        rows.sort((a, b) => (a.canonical && b.canonical ? numeric.compare(a.id, b.id) : newest(a, b)));
      }
    }
    return result.sort(
      (a, b) =>
        numeric.compare(a.area ?? "", b.area ?? "") ||
        (a.chapter ?? Infinity) - (b.chapter ?? Infinity) ||
        numeric.compare(a.label, b.label),
    );
  }
  return mode === "Domain" ? result.sort((a, b) => a.label.localeCompare(b.label)) : result;
}
interface CardSnapshot {
  snapshotKey?: string;
  rules: Rule[];
  review?: { id: string; at: string };
}
export function cardKey(row: Decision, snapshot?: CardSnapshot) {
  // Passive events advance the command version without replacing the open card.
  const changes = row.history.filter(
    (event) => !["keep", "group", "discard-alternative"].includes(event.type),
  );
  const { review, snapshotKey, rules } = snapshot ?? {};
  if (!review) {
    return JSON.stringify([row.id, changes.length, snapshotKey]);
  }

  // A refresh of a different rule must not reset a pending answer.
  const rule = row.canonical && rules?.find((entry) => entry.ref === row.id);
  return JSON.stringify([row.id, changes.length, review.id, review.at, rule, row.proposal]);
}

// Groups start expanded. Areas are included so that they collapse together with their chapters.
export const expandedGroups = (groups: DecisionGroup[], value = true): Record<string, boolean> =>
  Object.fromEntries(
    groups.flatMap((group) => [...(group.area ? [group.area] : []), groupId(group)]).map((id) => [id, value]),
  );

export function decisionTree(groups: DecisionGroup[], render: (row: Decision) => ListItem, showEmpty = false) {
  const items: ListItem[] = [];
  const areas = new Map<string, ListItem>();
  for (const id of bookGroupSchema.options) {
    areas.set(id, { id, title: id, countBadge: 0, isGroup: true, children: [] });
  }

  for (const group of groups) {
    const { area, label, rows } = group;
    const id = groupId(group);
    const chapter = { id, title: label, countBadge: rows.length, isGroup: true, children: rows.map(render) };
    if (!area) {
      items.push(chapter);
    } else {
      const parent = areas.get(area)!;
      parent.countBadge! += rows.length;
      parent.children!.push(chapter);
    }
  }
  items.push(...[...areas.values()].filter((parent) => showEmpty || parent.countBadge));
  return { items, expanded: expandedGroups(groups) };
}
