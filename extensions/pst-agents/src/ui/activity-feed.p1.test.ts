import { expect, test } from "bun:test";
import { activityFeed, rowKey, threadRows } from "./activity-feed";
import type { ActivityTurn } from "./activity-view";

const at = (minute: number) => new Date(minute * 60000).toISOString();
const turn = (id: string, minute: number): ActivityTurn => ({
  id,
  threadId: id,
  threadCreatedAt: at(minute),
  actor: { name: "You" },
  markdown: id,
  createdAt: at(minute),
  answer: { text: "Done", truncated: false },
  status: "completed",
  actions: [],
  canOpen: true,
  canReply: true,
  startsSession: true,
  needsResolution: false,
});
test("Planner changes from overlapping session and run pages appear once between cards ordered by thread start", () => {
  const a = turn("a", 1),
    b = turn("b", 2);
  const reply = { ...turn("reply", 6), threadId: a.id, threadCreatedAt: a.createdAt };
  const change = (id: string, minute: number) => ({ id, summary: id, createdAt: at(minute) });
  a.actions = [change("manual", 1.5)];
  b.isAutomated = true;
  b.actions = [change("routine", 3)];
  const rows = activityFeed([a, b, reply], [change("linked", 5), ...b.actions]);
  expect(rows).toEqual([
    { turns: [a, reply] },
    { actions: a.actions },
    { turns: [b] },
    { actions: [...b.actions, change("linked", 5)] },
  ]);
  // On its own, a thread keeps its latest reply below the changes made before it.
  expect(activityFeed([a, reply], [change("linked", 5), change("later", 7)], true)).toEqual([
    { actions: [...a.actions, change("linked", 5)] },
    { turns: [a, reply] },
    { actions: [change("later", 7)] },
  ]);
});

test("six bubbles stay visible, seven collapse until expanded or the hidden part is restored", () => {
  const root = turn("root", 1);
  root.opening = { id: "o", text: "Starting" };
  root.posts = [{ id: "p", text: "Progress", sentTo: { kind: "activity" } }];
  const reply = { ...turn("reply", 2), threadId: root.id };
  const turns = [root, reply];
  const parts = () => threadRows(turns).rows.map((row) => row.part);
  expect(threadRows(turns, true).expanded).toBe(false);
  expect(parts()).toEqual(["prompt", "opening", "post-p", "answer", "prompt", "answer"]);
  root.posts.push({ id: "more", text: "More", sentTo: { kind: "activity" } });
  expect(parts()).toEqual(["prompt", "opening", "expand", "prompt", "answer"]);
  expect(threadRows(turns).additionalCount).toBe(3);
  const expanded = threadRows(turns, true);
  expect(expanded.rows).toHaveLength(7);
  const focus = { id: root.id, part: "post-more" };
  expect(threadRows(turns, undefined, focus)).toEqual(expanded);
  expect(threadRows(turns, false, focus)).toEqual(threadRows(turns));
  expect(threadRows(turns, undefined, { id: root.id, part: "prompt" })).toEqual(threadRows(turns));
  // A message the reader opened keeps its place when newer ones collapse the thread.
  const opened = threadRows(turns, undefined, undefined, new Set([rowKey({ item: root, part: "answer" })]));
  expect(opened.rows.map((row) => row.part)).toEqual(["prompt", "opening", "expand", "answer", "prompt", "answer"]);
  expect(opened.additionalCount).toBe(2);
  // Opening the message that a link restored must not fold the ones around it.
  const post = new Set([rowKey({ item: root, part: "post-more" })]);
  expect(threadRows(turns, undefined, focus, post).rows).toHaveLength(7);
  root.unsent = "Offline";
  expect(threadRows(turns)).toMatchObject({ expanded: false, additionalCount: 0 });
  expect(parts()).not.toContain("expand");
  root.unsent = undefined;
  root.isAutomated = true;
  reply.status = "running";
  expect(parts()).toEqual(["opening", "post-p", "post-more", "answer", "prompt", "answer", "status"]);
});
