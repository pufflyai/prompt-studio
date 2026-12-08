import { expect, test } from "bun:test";
import type { SessionMessage } from "pstdio-api-contracts";
import type { SessionsRouteDeps } from "../deps";
import type { SessionEventSink } from "../session-stream-connections";
import { streamPersonalSession } from "./stream-personal-session";

test("a remote conversation follows another run after its terminal snapshot without waiting for queue enrichment", async () => {
  type Update = { index: number; message: SessionMessage; live: boolean };
  const controller = new AbortController();
  const row = { id: "session", project_id: "project", status: "completed", updated_at: "first" };
  const releaseQueue = Promise.withResolvers<null>();
  const queueCaughtUp = Promise.withResolvers<void>();
  let queuePublished = Promise.withResolvers<unknown>();
  const idle = Promise.withResolvers<void>();
  const ended = Promise.withResolvers<void>();
  const active = Promise.withResolvers<void>();
  const reply = Promise.withResolvers<void>();
  let queueReads = 0;
  let queueVersion = 0;
  let queueUnavailable = false;
  let indexChanged: (() => void) | undefined;
  let rowChanged: (() => void) | undefined;
  let receiveMessage: ((update: Update) => void) | undefined;
  const deps = {
    sessionService: { get: async () => null },
    eventBus: {
      subscribe(notify: (event: unknown) => void) {
        rowChanged = () => notify({ table: "sessions", data: row });
        return () => {
          rowChanged = undefined;
        };
      },
    },
    personalHistoryService: {
      getSession: async () => ({ ...row }),
      queuedMessages: async () => {
        if (++queueReads === 1) return releaseQueue.promise;
        if (queueUnavailable) throw new Error("Queue temporarily unavailable");
        if (queueVersion) return { messages: [], queue: { revision: queueVersion } };
        queueCaughtUp.resolve();
        return null;
      },
      messages: async () => [],
      messagesReady: async () => true,
      watchVisibleIndex(_projectId: string, callback: () => void) {
        indexChanged = callback;
        return () => {
          indexChanged = undefined;
        };
      },
      watchMessages(_id: string, callback: (update: Update) => void) {
        receiveMessage = callback;
        return () => {
          receiveMessage = undefined;
        };
      },
    },
  } as unknown as SessionsRouteDeps;
  const sink: SessionEventSink = {
    get aborted() {
      return controller.signal.aborted;
    },
    onAbort: (listener) => controller.signal.addEventListener("abort", listener, { once: true }),
    sleep: () => new Promise<void>(() => {}),
    async write(event, data) {
      expect(event).not.toBe("end");
      const patch = data as { path: string; value: { status?: string } };
      if (event === "queued_messages") queuePublished.resolve(data);
      if (patch.path === "/session_status" && patch.value.status === "completed") {
        if (row.updated_at === "first") idle.resolve();
        else ended.resolve();
      }
      if (patch.path === "/session_status" && patch.value.status === "in_progress") active.resolve();
      if (patch.path === "/messages/0") reply.resolve();
    },
  };
  const running = streamPersonalSession("session", deps, sink, { projectId: "project" });
  try {
    await idle.promise;
    row.status = "in_progress";
    row.updated_at = "second";
    rowChanged?.();
    expect(await Promise.race([active.promise.then(() => "active"), Bun.sleep(500).then(() => "stalled")])).toBe(
      "active",
    );
    receiveMessage?.({
      index: 0,
      message: { id: "reply", role: "assistant", parts: [{ type: "text", text: "New turn" }] },
      live: true,
    });
    expect(await Promise.race([reply.promise.then(() => "reply"), running.then(() => "closed")])).toBe("reply");
    row.status = "completed";
    rowChanged?.();
    await ended.promise;
    releaseQueue.resolve(null);
    await queueCaughtUp.promise;
    queueVersion++;
    indexChanged?.();
    const nextQueue = () => Promise.race([queuePublished.promise, Bun.sleep(500).then(() => "stalled")]);
    const queue = { messages: [], queue: { revision: 1 } };
    expect(await nextQueue()).toEqual(queue);
    queuePublished = Promise.withResolvers();
    queueUnavailable = true;
    indexChanged?.();
    expect(await nextQueue()).toEqual({ error: "Could not refresh queued messages" });
    queuePublished = Promise.withResolvers();
    queueUnavailable = false;
    indexChanged?.();
    expect(await nextQueue()).toEqual(queue);
  } finally {
    controller.abort();
    releaseQueue.resolve(null);
    await running;
  }
  expect(receiveMessage).toBeUndefined();
  expect(indexChanged).toBeUndefined();
});

test("a live preview arriving before earlier completed messages is shown as soon as the gap closes", async () => {
  type Update = { index: number; message: SessionMessage; live: boolean };
  let listener: ((update: Update) => void) | undefined;
  const snapshot = Promise.withResolvers<void>();
  const previewShown = Promise.withResolvers<void>();
  const writes: unknown[] = [];
  const message = (id: string): SessionMessage => ({ id, role: "assistant", parts: [{ type: "text", text: id }] });
  const deps = {
    sessionService: { get: async () => null },
    eventBus: { subscribe: () => () => {} },
    personalHistoryService: {
      queuedMessages: async () => null,
      getSession: async () => ({ id: "session", project_id: "project", status: "in_progress" }),
      messages: async () => [],
      messagesReady: async () => false,
      watchMessages: (_id: string, callback: (update: Update) => void) => {
        listener = callback;
        return () => {
          listener = undefined;
        };
      },
    },
  } as unknown as SessionsRouteDeps;
  const controller = new AbortController();
  const sink: SessionEventSink = {
    get aborted() {
      return controller.signal.aborted;
    },
    onAbort() {},
    sleep: () => new Promise<void>(() => {}),
    async write(event, data) {
      const patch = data as { path?: string; value?: unknown };
      writes.push({ event, data });
      if (patch.path === "/messages") snapshot.resolve();
      if (patch.path === "/messages/1") {
        previewShown.resolve();
        controller.abort();
      }
    },
  };
  const running = streamPersonalSession("session", deps, sink);
  try {
    await snapshot.promise;
    listener!({ index: 1, message: message("streaming"), live: true });
    listener!({ index: 0, message: message("completed"), live: false });
    expect(await Promise.race([previewShown.promise.then(() => true), Bun.sleep(500).then(() => false)])).toBe(true);
    expect(writes).toContainEqual({
      event: "patch",
      data: { op: "add", path: "/messages/1", value: message("streaming") },
    });
  } finally {
    controller.abort();
    listener?.({ index: 0, message: message("completed"), live: false });
    await running;
  }
});

test.each([
  [true, true],
  [false, true],
  [true, false],
  [false, false],
])("a message arriving during a slow write drains immediately (live: %s, pending preview: %s)", async (live, pendingPreview) => {
  type Update = { index: number; message: SessionMessage; live: boolean };
  let listener: ((update: Update) => void) | undefined;
  const snapshot = Promise.withResolvers<void>();
  const blocked = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const row = { id: "session", project_id: "project", status: "in_progress" };
  const message = (id: string): SessionMessage => ({ id, role: "assistant", parts: [{ type: "text", text: id }] });
  const finalWrites: unknown[] = [];
  const deps = {
    sessionService: { get: async () => null },
    eventBus: { subscribe: () => () => {} },
    personalHistoryService: {
      queuedMessages: async () => null,
      getSession: async () => row,
      messages: async () =>
        row.status === "completed" ? [message("earlier-completed"), message("newer-message")] : [],
      messagesReady: async () => true,
      watchMessages: (_id: string, callback: (update: Update) => void) => {
        listener = callback;
        return () => {
          listener = undefined;
        };
      },
    },
  } as unknown as SessionsRouteDeps;
  const controller = new AbortController();
  const sink: SessionEventSink = {
    get aborted() {
      return controller.signal.aborted;
    },
    onAbort() {},
    sleep: () => new Promise<void>(() => {}),
    async write(_event, data) {
      const patch = data as { path?: string; value?: unknown };
      if (patch.path === "/messages") snapshot.resolve();
      if (patch.path === "/messages/0") {
        blocked.resolve();
        await release.promise;
      }
      if (patch.path === "/messages/1") finalWrites.push(patch.value);
    },
  };
  const running = streamPersonalSession("session", deps, sink);
  try {
    await snapshot.promise;
    if (pendingPreview) listener!({ index: 1, message: message("older-preview"), live: true });
    listener!({ index: 0, message: message("earlier-completed"), live: false });
    await blocked.promise;
    for (let index = 0; index < 100; index++) listener!({ index: 1, message: message(`intermediate-${index}`), live });
    listener!({ index: 1, message: message("newer-message"), live });
    row.status = "completed";
    release.resolve();
    await running;
    expect(finalWrites.at(-1)).toEqual(message("newer-message"));
    expect(finalWrites).toHaveLength(1);
  } finally {
    controller.abort();
    release.resolve();
    listener?.({ index: 0, message: message("earlier-completed"), live: false });
    await running;
  }
});

test("an ended follow stream does not send an in-flight queue result after end", async () => {
  const startedQueue = Promise.withResolvers<void>();
  const releaseQueue = Promise.withResolvers<{ messages: SessionMessage[] }>();
  const startedEnd = Promise.withResolvers<void>();
  const releaseEnd = Promise.withResolvers<void>();
  const controller = new AbortController();
  const events: string[] = [];
  const row = { id: "session", project_id: "project", status: "in_progress" };
  let visible = true;
  let rowChanged: (() => void) | undefined;
  const deps = {
    sessionService: { get: async () => null },
    eventBus: {
      subscribe(notify: (event: unknown) => void) {
        rowChanged = () => notify({ table: "sessions", data: row });
        return () => {
          rowChanged = undefined;
        };
      },
    },
    personalHistoryService: {
      getSession: async () => (visible ? row : null),
      messages: async () => [],
      watchMessages: () => () => {},
      watchVisibleIndex: () => () => {},
      queuedMessages: () => {
        startedQueue.resolve();
        return releaseQueue.promise;
      },
    },
  } as unknown as SessionsRouteDeps;
  const sink: SessionEventSink = {
    get aborted() {
      return controller.signal.aborted;
    },
    onAbort: (listener) => controller.signal.addEventListener("abort", listener, { once: true }),
    sleep: () => new Promise<void>(() => {}),
    async write(event) {
      events.push(event);
      if (event === "end") {
        startedEnd.resolve();
        await releaseEnd.promise;
      }
    },
  };
  const running = streamPersonalSession(row.id, deps, sink, { projectId: row.project_id });
  try {
    await startedQueue.promise;
    visible = false;
    rowChanged?.();
    await startedEnd.promise;
    releaseQueue.resolve({ messages: [] });
    await Bun.sleep(0);
    expect(events.at(-1)).toBe("end");
  } finally {
    controller.abort();
    releaseQueue.resolve({ messages: [] });
    releaseEnd.resolve();
    await running;
  }
});
