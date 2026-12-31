import { expect, test } from "bun:test";
import { viewDataEvents, type WebviewEventsClient } from "@pstdio/sdk/extensions";
import { plannerTicketsChanged } from "../events";
import { defaultCategories } from "../memory-categories";
import { categoryLabels } from "./category-labels";
import { entryOperation } from "./memory-draft";
import {
  acknowledgeDraft,
  createLoader,
  createReplyLoader,
  mergePage,
  readPages,
  refreshRows,
  subscribeAgentData,
} from "./model";

test("refresh rereads the loaded window and its cursor, including a changed routine on an exhausted second page", async () => {
  let enabled = true;
  let revision = "before";
  const calls: (string | undefined)[] = [];
  const read = async (cursor?: string) => {
    calls.push(cursor);
    return cursor
      ? { items: [{ id: "older", enabled, revision }], nextCursor: null }
      : { items: [{ id: "newer", enabled: true, revision: "first" }], nextCursor: "second" };
  };
  const loader = createLoader(
    () => readPages(read, 2),
    () => () => {},
  );
  const stop = loader.start();
  await loader.refresh();
  expect(loader.get().data?.nextCursor).toBeNull();
  enabled = false;
  revision = "paused";
  calls.length = 0;
  await loader.refresh();
  expect(calls).toEqual([undefined, "second"]);
  expect(loader.get().data?.items[1]).toEqual({ id: "older", enabled: false, revision: "paused" });
  stop();
});

test("incremental pages cannot replace a newer refresh or publish after disposal", async () => {
  const later = Promise.withResolvers<string>();
  let reads = 0;
  const loader = createLoader(
    async () => (reads++ ? later.promise : "initial"),
    () => () => {},
  );
  const stop = loader.start();
  await Promise.resolve();
  const before = loader.get();
  const refreshed = loader.refresh();
  expect(loader.get()).not.toBe(before);
  later.resolve("refreshed");
  await refreshed;
  stop();
  loader.replaceData("stale page");
  expect(loader.get().data).toBe("refreshed");
});

test("pending memory and routine acknowledgements preserve B typed while A saves, with their saved identity/revision", async () => {
  const memoryA = { entryId: "stable-entry", isNew: true, content: "A", revision: "before" };
  let memory: typeof memoryA | undefined = memoryA;
  const savedMemory = Promise.withResolvers<string>();
  const savingMemory = savedMemory.promise.then((revision) => {
    memory = acknowledgeDraft(memory, memoryA, { revision, isNew: false });
  });
  memory = { ...memoryA, content: "  B\r\n" };
  savedMemory.resolve("own-memory-revision");
  await savingMemory;
  expect(memory).toEqual({
    entryId: "stable-entry",
    isNew: false,
    content: "  B\r\n",
    revision: "own-memory-revision",
  });
  const routineA = { id: "", revision: "", prompt: "A", time: "09:00", timezone: "UTC" };
  let routine: typeof routineA | undefined = routineA;
  const savedRoutine = Promise.withResolvers<string>();
  const savingRoutine = savedRoutine.promise.then((revision) => {
    routine = acknowledgeDraft(routine, routineA, { id: "created-routine", revision });
  });
  routine = { ...routineA, prompt: "B", time: "10:00", timezone: "Europe/Stockholm" };
  savedRoutine.resolve("own-routine-revision");
  await savingRoutine;
  expect(routine).toEqual({
    id: "created-routine",
    revision: "own-routine-revision",
    prompt: "B",
    time: "10:00",
    timezone: "Europe/Stockholm",
  });
  expect(acknowledgeDraft(memoryA, memoryA, { revision: "saved" })).toBeUndefined();
  expect(acknowledgeDraft(undefined, routineA, { revision: "saved" })).toBeUndefined();
});

test("Activity observes host completion/waiting/failure and workspace changes; Settings does not subscribe to them", async () => {
  const handlers = new Map<Parameters<WebviewEventsClient["subscribe"]>[0], () => void>();
  const events: WebviewEventsClient = {
    subscribe(event, listener) {
      handlers.set(event, listener);
      return () => {
        handlers.delete(event);
      };
    },
  };
  let status = "running";
  const loader = createLoader(
    async () => status,
    (refresh) => subscribeAgentData(events, refresh, true),
  );
  const stop = loader.start();
  await loader.refresh();
  for (const next of ["completed", "awaiting-input", "failed"]) {
    status = next;
    handlers.get(viewDataEvents.sessionsChanged)?.();
    await Promise.resolve();
    expect(loader.get().data).toBe(next);
  }
  status = "planner change";
  handlers.get(plannerTicketsChanged)?.();
  await Promise.resolve();
  expect(loader.get().data).toBe(status);
  status = "workspace changed";
  handlers.get(viewDataEvents.workspacesChanged)?.();
  await Promise.resolve();
  expect(loader.get().data).toBe(status);
  stop();
  expect(handlers.size).toBe(0);
  const stopSettings = subscribeAgentData(events, () => {}, false);
  expect(handlers.has(viewDataEvents.sessionsChanged)).toBe(false);
  expect(handlers.has(viewDataEvents.workspacesChanged)).toBe(false);
  stopSettings();
  expect(handlers.size).toBe(0);
});

test("first-page refresh retains older loaded history, deduplicates stable IDs and replaces changed status", () => {
  const loaded = [
    { id: "current", status: "running" },
    { id: "older", status: "completed" },
  ];
  const merged = mergePage(
    [
      { id: "new", status: "accepted" },
      { id: "current", status: "completed" },
    ],
    loaded,
  );
  expect(merged).toEqual([
    { id: "new", status: "accepted" },
    { id: "current", status: "completed" },
    { id: "older", status: "completed" },
  ]);
  expect(
    mergePage(merged, [
      { id: "older", status: "completed" },
      { id: "oldest", status: "failed" },
    ]).map(({ id }) => id),
  ).toEqual(["new", "current", "older", "oldest"]);
});

const pending = <T>() => Promise.withResolvers<T>();
test("subscription precedes initial read and a newer event response wins over an older read", async () => {
  const first = pending<number>();
  const second = pending<number>();
  let subscribed = false;
  let refresh = () => {};
  let reads = 0;
  const loader = createLoader(
    () => {
      expect(subscribed).toBe(true);
      return reads++ ? second.promise : first.promise;
    },
    (listener) => {
      subscribed = true;
      refresh = listener;
      return () => {
        subscribed = false;
      };
    },
  );
  const stop = loader.start();
  refresh();
  second.resolve(2);
  await second.promise;
  await Promise.resolve();
  expect(loader.get().data).toBe(2);
  first.resolve(1);
  await first.promise;
  await Promise.resolve();
  expect(loader.get().data).toBe(2);
  stop();
  expect(subscribed).toBe(false);
});

test("a disposed resource never publishes an old response into its replacement", async () => {
  const read = pending<string>();
  const loader = createLoader(
    () => read.promise,
    () => () => {},
  );
  let notifications = 0;
  loader.subscribe(() => notifications++);
  const stop = loader.start();
  stop();
  read.resolve("old agent");
  await read.promise;
  await Promise.resolve();
  expect(loader.get().data).toBeUndefined();
  expect(notifications).toBe(1);
});

test("an unsuccessful refresh keeps the last visible data and exposes its error", async () => {
  let fail = false;
  const loader = createLoader(
    async () => {
      if (fail) throw new Error("offline");
      return "saved";
    },
    () => () => {},
  );
  const stop = loader.start();
  await loader.refresh();
  fail = true;
  await loader.refresh();
  expect(loader.get()).toMatchObject({ data: "saved", error: "offline", loading: false });
  stop();
});

test("Activity ignores unrelated session and workspace updates across loaded pages", () => {
  const handlers = new Map<
    Parameters<WebviewEventsClient["subscribe"]>[0],
    Parameters<WebviewEventsClient["subscribe"]>[1]
  >();
  let reads = 0;
  const stop = subscribeAgentData(
    {
      subscribe(event, listener) {
        handlers.set(event, listener);
        return () => handlers.delete(event);
      },
    },
    () => {
      reads++;
    },
    true,
    () => [
      { id: "one", sessionId: "s1", workspaceId: "w1" },
      { id: "two", sessionId: "s2", workspaceId: "w2" },
    ],
  );
  for (const event of [viewDataEvents.sessionsChanged, viewDataEvents.workspacesChanged]) {
    handlers.get(event)?.({ type: "changed", id: event.id, resourceIds: ["other"] });
  }
  expect(reads).toBe(0);
  handlers.get(viewDataEvents.sessionsChanged)?.({
    type: "changed",
    id: viewDataEvents.sessionsChanged.id,
    resourceIds: ["other", "s2"],
  });
  handlers.get(viewDataEvents.workspacesChanged)?.({
    type: "changed",
    id: viewDataEvents.workspacesChanged.id,
    resourceIds: ["w1"],
  });
  expect(reads).toBe(2);
  stop();
});

test("a session change refreshes only matching turns and retains the other loaded page", async () => {
  const handlers = new Map<
    Parameters<WebviewEventsClient["subscribe"]>[0],
    Parameters<WebviewEventsClient["subscribe"]>[1]
  >();
  const events: WebviewEventsClient = {
    subscribe(event, listener) {
      handlers.set(event, listener);
      return () => handlers.delete(event);
    },
  };
  const first = { id: "one", sessionId: "s1", status: "completed" };
  const second = { id: "two", sessionId: "s2", status: "running" };
  const full = { items: [first, second], nextCursor: "third" };
  const reads: string[][] = [];
  const gate = Promise.withResolvers<void>();
  const loader = createLoader(
    async () => full,
    (refresh, current) => subscribeAgentData(events, refresh, true, () => current()?.items),
    async (data, ids) =>
      refreshRows(data, ids, async (selected) => {
        reads.push(selected);
        await gate.promise;
        return [{ ...second, status: "completed" }];
      }),
  );
  const stop = loader.start();
  await loader.refresh();
  const changed = () =>
    handlers.get(viewDataEvents.sessionsChanged)?.({
      type: "changed",
      id: viewDataEvents.sessionsChanged.id,
      resourceIds: ["s2"],
    });
  changed();
  changed();
  expect(reads).toEqual([["two"]]);
  gate.resolve();
  await Bun.sleep(0);
  expect(loader.get().data?.items[0]).toBe(first);
  expect(loader.get().data?.items[1].status).toBe("completed");
  expect(loader.get().data?.nextCursor).toBe("third");
  stop();
});

test("scoped events during initial loading wait for visible rows", async () => {
  const handlers = new Map<
    Parameters<WebviewEventsClient["subscribe"]>[0],
    Parameters<WebviewEventsClient["subscribe"]>[1]
  >();
  const events: WebviewEventsClient = {
    subscribe(event, listener) {
      handlers.set(event, listener);
      return () => handlers.delete(event);
    },
  };
  const initial = Promise.withResolvers<{ id: string; sessionId: string }[]>();
  let reads = 0;
  const patches: string[][] = [];
  const loader = createLoader(
    () => {
      reads++;
      return initial.promise;
    },
    (refresh, current) => subscribeAgentData(events, refresh, true, current),
    async (data, ids) => {
      patches.push(ids);
      return data;
    },
  );
  const stop = loader.start();
  for (const id of ["other", "another", "s1"]) {
    handlers.get(viewDataEvents.sessionsChanged)?.({
      type: "changed",
      id: viewDataEvents.sessionsChanged.id,
      resourceIds: [id],
    });
  }
  expect(reads).toBe(1);
  initial.resolve([{ id: "one", sessionId: "s1" }]);
  await Bun.sleep(0);
  expect(patches).toEqual([["one"]]);
  stop();
});

test("pagination and row updates share pending replies for retained turns", async () => {
  const requests: string[][] = [];
  const gate = Promise.withResolvers<void>();
  const load = createReplyLoader<{ id: string }, string>(async (ids) => {
    requests.push(ids);
    await gate.promise;
    return ids.map((id) => ({ answer: id }));
  });
  const a = { id: "a" },
    b = { id: "b" },
    c = { id: "c" };
  const first = load([a, b]);
  const next = load([a, b, c]);
  const patched = load([a, { id: "b" }, c]);
  expect(requests).toEqual([["a", "b"], ["c"], ["b"]]);
  gate.resolve();
  expect(await Promise.all(first)).toEqual(["a", "b"]);
  expect(await Promise.all(next)).toEqual(["a", "b", "c"]);
  expect(await Promise.all(patched)).toEqual(["a", "b", "c"]);
});

test("Activity reconciles events with incoming refresh and pagination rows", async () => {
  const handlers = new Map<
    Parameters<WebviewEventsClient["subscribe"]>[0],
    Parameters<WebviewEventsClient["subscribe"]>[1]
  >();
  const events: WebviewEventsClient = {
    subscribe(event, listener) {
      handlers.set(event, listener);
      return () => handlers.delete(event);
    },
  };
  const rows = [{ id: "a", sessionId: "s1" }];
  const patches: string[][] = [];
  const gate = Promise.withResolvers<typeof rows>();
  let reads = 0;
  const loader = createLoader(
    async () => (++reads === 1 ? rows : gate.promise),
    (refresh, current) => subscribeAgentData(events, refresh, true, current),
    async (data, ids) => {
      patches.push(ids);
      return data;
    },
  );
  const stop = loader.start();
  await Bun.sleep(0);
  const change = (id: string) =>
    handlers.get(viewDataEvents.sessionsChanged)?.({
      type: "changed",
      id: viewDataEvents.sessionsChanged.id,
      resourceIds: [id],
    });
  const request = loader.refresh();
  change("s2");
  const refreshed = [...rows, { id: "b", sessionId: "s2" }];
  gate.resolve(refreshed);
  await request;
  await Bun.sleep(0);
  expect(patches).toEqual([["b"]]);
  const finish = loader.beginPage();
  change("s3");
  loader.replaceData([...refreshed, { id: "c", sessionId: "s3" }]);
  finish();
  expect(patches).toEqual([["b"], ["c"]]);
  stop();
});

test("intent and acceptance events plus the send acknowledgement schedule one trailing read", async () => {
  let reads = 0;
  const gate = Promise.withResolvers<number>();
  let notify = () => {};
  const loader = createLoader(
    async () => (++reads === 2 ? gate.promise : reads),
    (refresh) => {
      notify = refresh;
      return () => {};
    },
  );
  const stop = loader.start();
  await Bun.sleep(0);
  notify();
  notify();
  void loader.invalidate();
  expect(reads).toBe(2);
  gate.resolve(2);
  await Bun.sleep(0);
  expect(reads).toBe(3);
  expect(loader.get().data).toBe(3);
  stop();
});

test("linked Activity picks up an older session when a new message arrives and drops removed links", async () => {
  const handlers = new Map<
    Parameters<WebviewEventsClient["subscribe"]>[0],
    Parameters<WebviewEventsClient["subscribe"]>[1]
  >();
  let selected: string[] | undefined;
  const stop = subscribeAgentData(
    {
      subscribe(event, listener) {
        handlers.set(event, listener);
        return () => handlers.delete(event);
      },
    },
    (ids) => {
      selected = ids;
    },
    "sessions",
    () => [{ id: "removed", sessionId: "removed" }],
  );
  handlers.get(viewDataEvents.sessionsChanged)?.({
    type: "changed",
    id: viewDataEvents.sessionsChanged.id,
    resourceIds: ["removed", "older", "unrelated"],
  });
  expect(selected).toEqual(["removed", "older", "unrelated"]);
  const page = await refreshRows({ items: [{ id: "removed" }] }, selected!, async () => [{ id: "older" }], "sessions");
  expect(page.items).toEqual([{ id: "older" }]);
  handlers.get(viewDataEvents.resourceAnchorsChanged)?.({
    type: "changed",
    id: viewDataEvents.resourceAnchorsChanged.id,
  });
  expect(selected).toBeUndefined();
  stop();
});

test("failed Activity reads keep an error visible even without a message", async () => {
  const loader = createLoader(
    async () => {
      throw Object.assign(new Error(), { name: "CommandOutcomeError" });
    },
    () => () => {},
  );
  const stop = loader.start();
  await loader.refresh();
  expect(loader.get().error).toBeTruthy();
  expect(loader.get().error).not.toContain("CommandOutcomeError");
  stop();
});

test("a translated default never hides a custom memory category of the same name", () => {
  const french = (key: string, fallback?: string) => (key === "agents.memoryGeneral" ? "Général" : (fallback ?? ""));
  expect(categoryLabels(french, defaultCategories).get("general")).toBe("Général");
  const labels = categoryLabels(french, [
    ...defaultCategories,
    { id: "custom", name: "Général", color: "blue", icon: null },
  ]);
  expect(labels.get("general")).toBe("General");
  expect(labels.get("custom")).toBe("Général");
});

test("reviewing a concurrent category move keeps it unless the user selects a different category", () => {
  const latest = { content: "Original", category: "workflow" };
  const edit = { entryId: "one", isNew: false, revision: "before", content: "Original" };
  expect(entryOperation(edit, latest)).toBeUndefined();
  const replacement = entryOperation({ ...edit, content: "Revised" }, latest);
  expect(replacement).toMatchObject({ kind: "replace", content: "Revised" });
  expect(replacement).not.toHaveProperty("category");
  expect(entryOperation({ ...edit, category: "project" }, latest)).toEqual({
    kind: "categorize",
    entryId: "one",
    category: "project",
  });
  expect(entryOperation({ ...edit, category: "project", content: "Revised" }, latest)).toMatchObject({
    kind: "replace",
    category: "project",
  });
});
