import type { ActivitySource } from "./activity-links";
import type { RunMessage } from "./activity-thread";
import type { ActivityTurn } from "./activity-view";
import { groupThreads } from "./model";

export type PlannerChange = { id: string; summary: string; createdAt: string; href?: string };

type FeedRow = { turns: ActivityTurn[] } | { actions: PlannerChange[] };

// Thread cards keep their last turn's position. A focused thread includes its session's changes.
export function activityFeed(items: ActivityTurn[], linked: PlannerChange[] = []) {
  const events = new Map([...linked, ...items.flatMap((item) => item.actions)].map((action) => [action.id, action]));
  const pending = [...events.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const rows: FeedRow[] = [];
  let index = 0;
  for (const turns of groupThreads(items)) {
    const at = Date.parse(turns[turns.length - 1].createdAt);
    const start = index;
    while (index < pending.length && Date.parse(pending[index].createdAt) < at) index++;
    if (index > start) rows.push({ actions: pending.slice(start, index) });
    rows.push({ turns });
  }
  if (index < pending.length) rows.push({ actions: pending.slice(index) });
  return rows;
}

type Row = { item: ActivityTurn; part: string; post?: RunMessage };

export function threadRows(turns: ActivityTurn[], expanded: boolean, focus?: ActivitySource) {
  const rows: Row[] = [];
  for (const item of turns) {
    if (!item.isAutomated) rows.push({ item, part: "prompt" });
    if (item.opening) rows.push({ item, part: "opening", post: item.opening });
    for (const post of item.posts ?? []) rows.push({ item, part: `post-${post.id}`, post });
    if (item.answer) rows.push({ item, part: "answer" });
    if (!item.answer || item.status !== "completed") rows.push({ item, part: "status" });
  }
  const messages = rows.filter((row) => row.part !== "status");
  if (expanded || messages.length <= 6) return rows;
  const middle = messages.slice(2, -2);
  if (middle.some((row) => row.item.id === focus?.id && row.part === focus.part)) return rows;
  const hidden = new Set(middle);
  return rows.flatMap((row) => {
    if (row === middle[0]) return [{ item: row.item, part: "expand" }];
    return hidden.has(row) ? [] : [row];
  });
}
