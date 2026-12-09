import { expect, test } from "bun:test";
import { IDBFactory } from "fake-indexeddb";
import { createPaintCache } from "./paint-cache";

test("accepted data survives a new owner and remains isolated by authority and project", async () => {
  const database = new IDBFactory();
  const first = createPaintCache(database, "session-a");
  await first.ready;
  first.put("project-a", "query", { title: "Accepted" });
  await first.flush();
  first.close();
  const next = createPaintCache(database, "session-a");
  const other = createPaintCache(database, "session-b");
  await Promise.all([next.ready, other.ready]);
  expect(next.get("project-a", "query")).toEqual({ title: "Accepted" });
  expect(next.get("project-b", "query")).toBeUndefined();
  expect(other.get("project-a", "query")).toBeUndefined();
  next.close();
  other.close();
});

test("late hydration cannot replace a value accepted while the database was opening", async () => {
  const database = new IDBFactory();
  const first = createPaintCache(database, "session");
  await first.ready;
  first.put("project", "query", "old");
  await first.flush();
  first.close();
  const next = createPaintCache(database, "session");
  next.put("project", "query", "new");
  await next.ready;
  expect(next.get("project", "query")).toBe("new");
  await next.flush();
  next.close();
});

test("project and byte limits evict old values, oversized replacements and expired data", async () => {
  const database = new IDBFactory();
  let now = 1;
  const cache = createPaintCache(database, "session", {
    maxProjects: 2,
    maxBytes: 120,
    maxEntryBytes: 100,
    maxAge: 100,
    now: () => now,
  });
  await cache.ready;
  cache.put("one", "key", "first");
  cache.put("two", "key", "second");
  cache.put("three", "key", "third");
  expect(cache.get("one", "key")).toBeUndefined();
  cache.put("three", "key", "x".repeat(101));
  expect(cache.get("three", "key")).toBeUndefined();
  now = 102;
  expect(cache.get("two", "key")).toBeUndefined();
  await cache.flush();
  cache.close();
});

test("clearing a project while opening prevents its old disk values from returning", async () => {
  const database = new IDBFactory();
  const first = createPaintCache(database, "session");
  await first.ready;
  first.put("project", "query", "secret");
  await first.flush();
  first.close();
  const next = createPaintCache(database, "session");
  next.clearProject("project");
  await next.ready;
  expect(next.get("project", "query")).toBeUndefined();
  await next.flush();
  next.close();
});

test("an older peer cannot replace a newer persisted value when it flushes later", async () => {
  const database = new IDBFactory();
  const old = createPaintCache(database, "session", { now: () => 1 });
  const current = createPaintCache(database, "session", { now: () => 2 });
  await Promise.all([old.ready, current.ready]);
  current.put("project", "query", "new");
  await current.flush();
  old.put("project", "query", "old");
  await old.flush();
  const reopened = createPaintCache(database, "session", { now: () => 3 });
  await reopened.ready;
  expect(reopened.get("project", "query")).toBe("new");
  old.close();
  current.close();
  reopened.close();
});
