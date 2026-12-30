import type { ActivitySource } from "./activity-links";
import type { RunMessage } from "./activity-thread";
import type { ActivityTurn } from "./activity-view";
import { groupThreads } from "./model";

export type PlannerChange = { id: string; summary: string; createdAt: string; href?: string };

type FeedRow = { turns: ActivityTurn[] } | { actions: PlannerChange[] };

// Thread cards keep the position of their start, so a reply never moves one. A focused thread includes its session's
// changes. It has no order to keep, so changes before its last turn go above it and its replies stay at the end.
export function activityFeed(items: ActivityTurn[], linked: PlannerChange[] = [], focused = false) {
  const events = new Map([...linked, ...items.flatMap((item) => item.actions)].map((action) => [action.id, action]));
  const pending = [...events.values()].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const rows: FeedRow[] = [];
  let index = 0;
  for (const turns of groupThreads(items)) {
    const at = Date.parse(focused ? turns[turns.length - 1].createdAt : turns[0].threadCreatedAt);
    const start = index;
    while (index < pending.length && Date.parse(pending[index].createdAt) < at) index++;
    if (index > start) rows.push({ actions: pending.slice(start, index) });
    rows.push({ turns });
  }
  if (index < pending.length) rows.push({ actions: pending.slice(index) });
  return rows;
}

export type ThreadRow = { item: ActivityTurn; part: string; post?: RunMessage };

export const rowKey = ({ item, part }: ThreadRow) => JSON.stringify([item.id, part]);

/** A one-time wake can finish before its reply is saved with the run. Its row reads the reply from the session. */
const hasUnsavedReply = (item: ActivityTurn) => item.isScheduled && item.status === "completed" && item.canOpen;

/** Rows in `opened` were expanded by the reader and never collapse with the rest of the thread. */
export function threadRows(
  turns: ActivityTurn[],
  expansion?: boolean,
  focus?: ActivitySource,
  opened?: ReadonlySet<string>,
) {
  const rows: ThreadRow[] = [];
  for (const item of turns) {
    if (!item.isAutomated) rows.push({ item, part: "prompt" });
    if (item.opening) rows.push({ item, part: "opening", post: item.opening });
    for (const post of item.posts ?? []) rows.push({ item, part: `post-${post.id}`, post });
    if (item.answer || hasUnsavedReply(item)) rows.push({ item, part: "answer" });
    if (!item.answer || item.status !== "completed") rows.push({ item, part: "status" });
  }
  const messages = rows.filter((row) => row.part !== "status");
  if (messages.length <= 6) return { rows, expanded: false, additionalCount: 0 };
  const inner = messages.slice(2, -2);
  // A message that was not sent waits for the reader, so it never collapses.
  const middle = inner.filter((row) => !row.item.unsent && !opened?.has(rowKey(row)));
  // Restoring a link reveals its message until the person explicitly collapses the thread.
  const expanded = expansion ?? inner.some((row) => row.item.id === focus?.id && row.part === focus.part);
  if (expanded) return { rows, expanded, additionalCount: middle.length };
  const hidden = new Set(middle);
  const visible = rows.flatMap((row) => {
    if (row === middle[0]) return [{ item: row.item, part: "expand" }];
    return hidden.has(row) ? [] : [row];
  });
  return { rows: visible, expanded, additionalCount: middle.length };
}
