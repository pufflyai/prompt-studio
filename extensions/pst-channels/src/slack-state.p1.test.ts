import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Message, type QueueEntry } from "chat";
import { SlackState } from "./slack-state";

const directories: string[] = [];
const directory = () => {
  const root = mkdtempSync(join(tmpdir(), "channels-state-"));
  directories.push(root);
  return root;
};

afterEach(() => {
  for (const root of directories.splice(0)) rmSync(root, { force: true, recursive: true });
});

test("persists subscriptions, cache, trimmed lists and FIFO queues across a restart", async () => {
  const root = directory();
  const first = new SlackState(root, () => 10);
  await first.connect();
  await first.subscribe("thread");
  expect(await first.setIfNotExists("cache", { value: "kept" })).toBe(true);
  expect(await first.setIfNotExists("cache", { value: "replaced" })).toBe(false);
  for (const n of [1, 2, 3]) await first.appendToList("list", n, { maxLength: 2, ttlMs: 100 });
  const queued = (id: string, expiresAt: number): QueueEntry => ({
    message: new Message({
      id,
      threadId: "thread",
      text: id,
      formatted: { type: "root", children: [] },
      raw: {},
      author: { userId: "U1", userName: "owner", fullName: "Owner", isBot: false, isMe: false },
      metadata: { dateSent: new Date(10), edited: false },
      attachments: [],
    }),
    expiresAt,
    enqueuedAt: 10,
  });
  for (const [id, expiry] of [
    ["expired", 15],
    ["first", 80],
    ["second", 80],
  ] as const) {
    await first.enqueue("thread", queued(id, expiry), 3);
  }
  await first.disconnect();

  const reopened = new SlackState(root, () => 20);
  await reopened.connect();
  try {
    expect(await reopened.isSubscribed("thread")).toBe(true);
    expect(await reopened.get("cache")).toEqual({ value: "kept" });
    expect(await reopened.getList("list")).toEqual([2, 3]);
    expect(await reopened.queueDepth("thread")).toBe(2);
    expect((await reopened.dequeue("thread"))?.message).toMatchObject({ id: "first" });
    expect((await reopened.dequeue("thread"))?.message).toMatchObject({ id: "second" });
    expect(await reopened.dequeue("thread")).toBeNull();
    await reopened.unsubscribe("thread");
    await reopened.delete("cache");
    expect(await reopened.isSubscribed("thread")).toBe(false);
    expect(await reopened.get("cache")).toBeNull();
  } finally {
    await reopened.disconnect();
  }
});

test("expired values and expired lock tokens cannot replace current state", async () => {
  let now = 0;
  const state = new SlackState(directory(), () => now);
  await state.connect();
  try {
    await state.set("key", "old", 50);
    const old = (await state.acquireLock("thread", 50))!;
    expect(await state.acquireLock("thread", 10)).toBeNull();
    now = 50;
    expect(await state.get("key")).toBeNull();
    expect(await state.setIfNotExists("key", "new", 10)).toBe(true);
    const current = (await state.acquireLock("thread", 50))!;
    await state.releaseLock(old);
    expect(await state.extendLock(old, 500)).toBe(false);
    expect(await state.extendLock(current, 100)).toBe(true);
    now = 105;
    expect(await state.acquireLock("thread", 10)).toBeNull();
    await state.forceReleaseLock("thread");
    expect(await state.acquireLock("thread", 10)).not.toBeNull();
  } finally {
    await state.disconnect();
  }
});

test("does not clean up cache files through a linked values directory", async () => {
  const root = directory();
  const outside = directory();
  const retained = join(outside, "00000000-0000-0000-0000-000000000001.json");
  writeFileSync(retained, "preserve");
  symlinkSync(outside, join(root, "values"), "junction");
  const state = new SlackState(root);
  try {
    await expect(state.connect()).rejects.toThrow("local directory");
    expect(readFileSync(retained, "utf8")).toBe("preserve");
  } finally {
    await state.disconnect();
  }
});
