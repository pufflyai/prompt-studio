import { expect, test } from "bun:test";
import { activityFeed, threadRows } from "./activity-feed";
import type { ActivityTurn } from "./activity-view";

const at = (minute: number) => new Date(minute * 60000).toISOString();
const turn = (id: string, minute: number): ActivityTurn => ({
  id,
  threadId: id,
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
test("Planner changes from overlapping session and run pages appear once between cards ordered by latest turn", () => {
  const a = turn("a", 1),
    b = turn("b", 2);
  const reply = { ...turn("reply", 6), threadId: a.id };
  const change = (id: string, minute: number) => ({ id, summary: id, createdAt: at(minute) });
  a.actions = [change("manual", 4)];
  b.isAutomated = true;
  b.actions = [change("routine", 3)];
  const rows = activityFeed([a, b, reply], [change("linked", 5), ...b.actions]);
  expect(rows).toEqual([
    { turns: [b] },
    { actions: [...b.actions, ...a.actions, change("linked", 5)] },
    { turns: [a, reply] },
  ]);
});

test("six bubbles stay visible, seven collapse until expanded or the hidden part is restored", () => {
  const root = turn("root", 1);
  root.opening = { id: "o", text: "Starting" };
  root.posts = [{ id: "p", text: "Progress", sentTo: { kind: "activity" } }];
  const reply = { ...turn("reply", 2), threadId: root.id };
  const turns = [root, reply];
  const parts = () => threadRows(turns, false).map((row) => row.part);
  expect(parts()).toEqual(["prompt", "opening", "post-p", "answer", "prompt", "answer"]);
  root.posts.push({ id: "more", text: "More", sentTo: { kind: "activity" } });
  expect(parts()).toEqual(["prompt", "opening", "expand", "prompt", "answer"]);
  const expanded = threadRows(turns, true);
  expect(expanded).toHaveLength(7);
  expect(threadRows(turns, false, { id: root.id, part: "post-more" })).toEqual(expanded);
  expect(threadRows(turns, false, { id: root.id, part: "prompt" })).toHaveLength(5);
  root.isAutomated = true;
  reply.status = "running";
  expect(parts()).toEqual(["opening", "post-p", "post-more", "answer", "prompt", "answer", "status"]);
});
