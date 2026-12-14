import { expect, test } from "bun:test";
import { AsyncLocalStorage } from "node:async_hooks";
import { nativeSubmissionIndex, saveNativeSubmission, updateNativeSubmission } from "./native-submission";
import { watch, watchConversation } from "./watch";
import { createWatchObservationFixture } from "./watch-observation.test-fixture";
import { createTranscriptWatch } from "./watch-transcript";

test.each([
  "open",
  "resume",
])("one transcript watch delivers replies on %s while metadata is pending", async (action) => {
  const f = createWatchObservationFixture();
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const observeMetadata = f.ctx.sessions.observeMetadata;
  if (action === "open") {
    f.ctx.sessions.observeMetadata = async (...args) => {
      held.resolve();
      await release.promise;
      return observeMetadata(...args);
    };
  } else {
    const getCommands = f.ctx.sessions.getHarnessCommands;
    f.ctx.sessions.getHarnessCommands = async (id) => {
      if (f.session.status === "in_progress") {
        held.resolve();
        await release.promise;
      }
      return getCommands(id);
    };
  }
  const attached = Promise.withResolvers<Parameters<typeof f.state.stream>[0]>();
  const displayed = Promise.withResolvers<unknown>();
  const reply = { id: "live", role: "assistant" as const, parts: [{ type: "text" as const, text: "Progress" }] };
  f.state.wrote = (frame) => {
    if ("snapshot" in frame && frame.snapshot.messages) displayed.resolve(frame.snapshot.messages);
  };
  f.state.stream = async (onEvent, signal, follow) => {
    expect(follow).toBe(true);
    const data = { sessionId: "s", observation: { remote: false, harnessId: "agent" } };
    await onEvent({ event: "ready", data });
    attached.resolve(onEvent);
    if (signal && !signal.aborted)
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
  };
  const watching = watchConversation(f.ctx, { type: "session", id: "s" });
  try {
    if (action === "resume") {
      await f.connected;
      f.session.status = "in_progress";
      f.session.lastRequestStarted = "2026-12-07T10:14:22Z";
      f.change("session");
    }
    await held.promise;
    const onEvent = await attached.promise;
    await onEvent({ event: "patch", data: { op: "replace", path: "/messages", value: [reply] } });
    expect(await displayed.promise).toEqual([reply]);
    expect(f.counts.stream).toBe(1);
  } finally {
    release.resolve();
    f.controller.abort();
    await watching;
  }
});

test("the session stream opens with saved messages and restores native controls when the harness returns", async () => {
  const f = createWatchObservationFixture();
  const getCommands = f.ctx.sessions.getHarnessCommands;
  f.ctx.sessions.getHarnessCommands = async () => {
    throw new Error("Codex app-server connection closed.");
  };
  const messages = [{ id: "saved", role: "user" as const, parts: [{ type: "text" as const, text: "Saved message" }] }];
  f.state.stream = async (onEvent) =>
    onEvent({ event: "patch", data: { op: "replace", path: "/messages", value: messages } });
  const displayed = Promise.withResolvers<unknown>();
  const recovered = Promise.withResolvers<boolean>();
  f.state.wrote = (frame) => {
    if (!("snapshot" in frame)) return;
    if (frame.snapshot.messages) displayed.resolve(frame.snapshot.messages);
    if (frame.snapshot.harness?.commands.some((command) => command.name === "/first")) recovered.resolve(true);
  };
  const watching = watchConversation(f.ctx, { type: "session", id: "s" });
  try {
    expect(await Promise.race([watching, displayed.promise])).toEqual(messages);
    f.ctx.sessions.getHarnessCommands = getCommands;
    f.change("harness");
    expect(await Promise.race([watching, recovered.promise])).toBe(true);
    expect(f.counts.stream).toBe(1);
  } finally {
    f.controller.abort();
    await watching.catch(() => undefined);
  }
});

test("another session's native inputs do not refresh this conversation's metadata", async () => {
  const f = createWatchObservationFixture();
  const watching = watchConversation(f.ctx, { type: "session", id: "s" });
  const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
  try {
    await f.connected;
    const baseline = { ...f.counts };
    const draft = { text: "Other conversation", attachments: [], values: {} };
    await saveNativeSubmission(f.ctx, "other", { draft, operation: { kind: "command", text: "/other" } }, null, true);
    await turn();
    expect(f.counts).toEqual(baseline);
  } finally {
    f.controller.abort();
    await watching;
  }
});

test("updating and deleting an existing native input refreshes only its mounted conversation and retires on abort", async () => {
  const f = createWatchObservationFixture();
  const draft = { text: "Saved input", attachments: [], values: {} };
  const file = await f.ctx.storage.files.put({
    name: "native-input.json",
    data: new TextEncoder().encode(JSON.stringify({ draft, operation: { kind: "command", text: "/first" } })),
  });
  const recordId = f.ctx.storage.records.id("native-input:existing");
  await f.ctx.storage.records.commit({
    operationId: "existing-input-without-anchor",
    edits: [
      {
        recordId,
        replace: {
          sessionId: "s",
          fileId: file.id,
          previousRequest: null,
          requestStarted: null,
          started: true,
          state: "pending",
          createdAt: "2026-11-09T00:00:00Z",
        },
      },
    ],
  });
  const watching = watchConversation(f.ctx, { type: "session", id: "s" });
  const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
  const nextSnapshot = () => {
    const updated = Promise.withResolvers<void>();
    f.state.wrote = (frame) => {
      if ("snapshot" in frame && frame.snapshot.sentTag === null) updated.resolve();
    };
    return updated.promise;
  };
  const indexed = async () =>
    (
      await f.ctx.storage.records.query({
        index: nativeSubmissionIndex.name,
        where: { field: "sessionId", op: "eq", value: "s" },
        limit: 100,
      })
    ).records.map((record) => record.recordId);
  try {
    await f.connected;
    const baseline = { ...f.counts };
    const hidden = nextSnapshot();
    await updateNativeSubmission(f.ctx, recordId, { hidden: true });
    await hidden;
    await turn();
    expect(f.counts.native).toBeGreaterThan(baseline.native);
    expect({ ...f.counts, native: baseline.native }).toEqual(baseline);
    expect(await indexed()).toEqual([recordId]);

    const beforeDelete = f.counts.native;
    const deleted = nextSnapshot();
    await updateNativeSubmission(f.ctx, recordId, { state: "confirmed" });
    await deleted;
    await turn();
    expect(f.counts.native).toBeGreaterThan(beforeDelete);
    expect(await indexed()).toEqual([]);
  } finally {
    f.controller.abort();
    await watching;
  }
  const retired = { ...f.counts };
  await saveNativeSubmission(f.ctx, "s", { draft, operation: { kind: "command", text: "/first" } }, null, false);
  await turn();
  expect(f.counts).toEqual(retired);
});

test("idle local sessions stay quiet; native command and workspace hints read only their own fields", async () => {
  const f = createWatchObservationFixture();
  const watching = watchConversation(f.ctx, { type: "session", id: "s" });
  try {
    await f.connected;
    await Bun.sleep(2100);
    expect(f.counts).toMatchObject({ execution: 1, session: 1, queue: 1, harness: 1, workspace: 1, stream: 1 });
    f.state.command = "/second";
    const updated = Promise.withResolvers<void>();
    f.state.wrote = (frame) => {
      if ("snapshot" in frame && frame.snapshot.harness?.commands.some((command) => command.name === "/second"))
        updated.resolve();
    };
    f.change("harness");
    f.change("harness");
    await updated.promise;
    expect(f.counts).toMatchObject({ execution: 1, session: 1, queue: 1, harness: 2, workspace: 1, stream: 1 });
    f.change("workspace");
    await Bun.sleep(0);
    expect(f.counts).toMatchObject({ execution: 1, session: 1, queue: 1, harness: 2, workspace: 2, stream: 1 });
  } finally {
    f.controller.abort();
    await watching;
  }
  expect(f.counts.closed).toBe(1);
});

test("session change notifications refresh the conversation outside the host callback", async () => {
  const f = createWatchObservationFixture();
  const callback = new AsyncLocalStorage<boolean>();
  const writing = Promise.withResolvers<void>();
  const releaseWrite = Promise.withResolvers<void>();
  const refreshed = Promise.withResolvers<string>();
  const write = f.ctx.stream.write;
  f.ctx.stream.write = async (frame) => {
    writing.resolve();
    await releaseWrite.promise;
    return write(frame);
  };
  let readsInCallback = 0;
  f.state.readExecution = async () => {
    if (callback.getStore()) readsInCallback++;
    return { kind: "local", available: true };
  };
  f.state.wrote = (frame) => {
    if ("snapshot" in frame && (frame.snapshot.values?.harness as { model?: string })?.model === "B")
      refreshed.resolve("B");
  };
  const watching = watchConversation(f.ctx, { type: "session", id: "s" });
  const ended = watching.then(
    () => "Conversation watcher ended",
    (error: Error) => error.message,
  );
  try {
    await writing.promise;
    f.session.lastSelectedModel = "B";
    callback.run(true, () => f.change("session"));
    await new Promise<void>((resolve) => setImmediate(resolve));
    releaseWrite.resolve();
    expect(await Promise.race([refreshed.promise, ended])).toBe("B");
    expect(readsInCallback).toBe(0);
  } finally {
    releaseWrite.resolve();
    f.controller.abort();
    await ended;
  }
});

test("a later command hint cannot erase an interrupted session metadata refresh", async () => {
  const f = createWatchObservationFixture();
  const held = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const updated = Promise.withResolvers<void>();
  const watching = watchConversation(f.ctx, { type: "session", id: "s" });
  try {
    await f.connected;
    f.session.lastSelectedModel = "B";
    f.state.readExecution = async () => {
      held.resolve();
      await release.promise;
      return { kind: "local", available: true };
    };
    f.state.wrote = (frame) => {
      if ("snapshot" in frame && (frame.snapshot.values?.harness as { model?: string })?.model === "B")
        updated.resolve();
    };
    f.change("session");
    await held.promise;
    f.change("harness");
    release.resolve();
    await updated.promise;
    expect(f.counts.session).toBeGreaterThan(1);
  } finally {
    release.resolve();
    f.controller.abort();
    await watching;
  }
});

test("failed stream recovery reconnects without polling the session snapshot", async () => {
  const f = createWatchObservationFixture();
  const reconnected = Promise.withResolvers<void>();
  f.state.stream = async () => {
    if (f.counts.stream === 2) reconnected.resolve();
    throw new Error("Connection lost");
  };
  const watching = watchConversation(f.ctx, { type: "session", id: "s" });
  try {
    await reconnected.promise;
    expect(f.counts).toMatchObject({ execution: 1, session: 1, queue: 1, harness: 1, stream: 2 });
  } finally {
    f.controller.abort();
    await watching;
  }
});

test.each([
  "follow",
  "initial legacy",
])("reconnects an ended %s observation without relabeling its run", async (kind) => {
  const f = createWatchObservationFixture();
  const attached = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const reconnected = Promise.withResolvers<void>();
  f.state.stream = async (onEvent) => {
    if (f.counts.stream === 1) {
      const observation = kind === "follow" ? { remote: true, harnessId: "agent" } : undefined;
      const data = { sessionId: "s", observation };
      await onEvent({ event: "ready", data });
      attached.resolve();
      await finish.promise;
      await onEvent({ event: "end", data: { status: "completed" } });
    } else reconnected.resolve();
  };
  const transcript = createTranscriptWatch(
    f.ctx,
    "s",
    async () => {},
    async () => {},
  );
  try {
    transcript.connect();
    await attached.promise;
    // The first metadata read could identify another run while the old host drains the first.
    if (kind === "initial legacy") transcript.updateLegacyRun(200);
    finish.resolve();
    const timeout = kind === "follow" ? 3000 : 500;
    expect(
      await Promise.race([reconnected.promise.then(() => "connected"), Bun.sleep(timeout).then(() => "stalled")]),
    ).toBe("connected");
    expect(f.counts.stream).toBe(2);
  } finally {
    finish.resolve();
    await transcript.close();
  }
});

test("a remote follow watch retires a delivered queue position during incremental patches and stale refreshes", async () => {
  const f = createWatchObservationFixture();
  const attached = Promise.withResolvers<Parameters<typeof f.state.stream>[0]>();
  const prompt = { role: "user" as const, parts: [{ type: "text" as const, text: "Continue" }] };
  const previews = [1, 2].map((position) => ({ ...prompt, id: `queued-prompt-s-${position}` }));
  const readQueue = f.state.readQueue;
  f.state.readQueue = async (id) => ({ ...(await readQueue(id)), messages: previews });
  f.state.readExecution = async () =>
    ({
      kind: "remote",
      available: true,
    }) as Awaited<ReturnType<typeof f.state.readExecution>>;
  f.state.stream = async (onEvent, signal) => {
    const data = { sessionId: "s", observation: { remote: true, harnessId: "agent" } };
    await onEvent({ event: "ready", data });
    await onEvent({ event: "patch", data: { op: "replace", path: "/messages", value: [] } });
    attached.resolve(onEvent);
    if (signal && !signal.aborted)
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
  };
  const watching = watchConversation(f.ctx, { type: "session", id: "s" });
  const queuedPositions = () =>
    f.frames
      .flatMap((frame) =>
        "snapshot" in frame && frame.snapshot.queuedFollowUps ? [frame.snapshot.queuedFollowUps] : [],
      )
      .at(-1)
      ?.map(({ position }) => position);
  try {
    const onEvent = await attached.promise;
    await f.connected;
    expect(queuedPositions()).toEqual([1, 2]);
    await onEvent({
      event: "patch",
      data: {
        op: "add",
        path: "/messages/0",
        value: { ...prompt, id: "native-id", sender: { type: "user", id: "reader", name: "Reader", requestId: "s:1" } },
      },
    });
    expect(queuedPositions()).toEqual([2]);

    const refreshed = Promise.withResolvers<void>();
    f.state.wrote = (frame) => {
      if ("snapshot" in frame && frame.snapshot.queuedFollowUps) refreshed.resolve();
    };
    f.change("session");
    expect(await Promise.race([refreshed.promise.then(() => "refreshed"), Bun.sleep(500).then(() => "stalled")])).toBe(
      "refreshed",
    );
    expect(queuedPositions()).toEqual([2]);
  } finally {
    f.controller.abort();
    await watching;
  }
});

test("an older stream ending cannot turn off a newer legacy run shown by metadata", async () => {
  const f = createWatchObservationFixture();
  const finish = Promise.withResolvers<void>();
  const secondReply = Promise.withResolvers<void>();
  f.session.status = "in_progress";
  f.session.lastRequestStarted = "2026-12-07T10:14:22Z";
  const reply = {
    id: "new-run",
    role: "assistant" as const,
    parts: [{ type: "text" as const, text: "Still working" }],
  };
  f.state.stream = async (onEvent, signal) => {
    await onEvent({ event: "ready", data: { sessionId: "s" } });
    if (f.counts.stream === 1) {
      await finish.promise;
      await onEvent({ event: "end", data: { status: "completed" } });
      return;
    }
    await onEvent({ event: "patch", data: { op: "replace", path: "/messages", value: [reply] } });
    if (signal && !signal.aborted)
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
  };
  f.state.wrote = (frame) => {
    if ("snapshot" in frame && frame.snapshot.messages?.some((message) => message.id === reply.id))
      secondReply.resolve();
  };
  const watching = watchConversation(f.ctx, { type: "session", id: "s" });
  try {
    await f.connected;
    finish.resolve();
    await secondReply.promise;
    const runStates = f.frames.flatMap((frame) =>
      "snapshot" in frame && frame.snapshot.streaming !== undefined ? [frame.snapshot.streaming] : [],
    );
    expect(runStates).toEqual([true]);
  } finally {
    finish.resolve();
    f.controller.abort();
    await watching;
  }
});

test("a failed first queue read preserves any queue already shown by the workbench", async () => {
  const f = createWatchObservationFixture();
  f.state.readQueue = async () => {
    throw new Error("Queue temporarily unavailable");
  };
  f.state.stream = async (onEvent, signal) => {
    const data = { sessionId: "s", observation: { remote: true, harnessId: "agent" } };
    await onEvent({ event: "ready", data });
    await onEvent({ event: "patch", data: { op: "replace", path: "/messages", value: [] } });
    if (signal && !signal.aborted)
      await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
  };
  const watching = watchConversation(f.ctx, { type: "session", id: "s" });
  try {
    await f.connected;
    expect(f.frames.some((frame) => "snapshot" in frame && frame.snapshot.queueReadOnly)).toBe(true);
    expect(f.frames.some((frame) => "snapshot" in frame && frame.snapshot.queuedFollowUps !== undefined)).toBe(false);
  } finally {
    f.controller.abort();
    await watching;
  }
});

test.each([true, false])("idle turns preserve the active run (renderer support: %s)", async (supportsTurnIdle) => {
  const f = createWatchObservationFixture();
  const attached = Promise.withResolvers<Parameters<typeof f.state.stream>[0]>();
  const hold = f.state.stream;
  f.state.stream = async (onEvent, signal) => {
    const data = { sessionId: "s", observation: { remote: false, harnessId: "agent" } };
    await onEvent({ event: "ready", data });
    attached.resolve(onEvent);
    await hold(onEvent, signal);
  };
  const watching = watch.run(f.ctx, { renderer: { resource: { type: "session", id: "s" }, supportsTurnIdle } });
  try {
    const send = await attached.promise;
    await f.connected;
    const patch = (path: string, value: unknown) => send({ event: "patch", data: { op: "replace", path, value } });
    const current = () =>
      Object.assign({}, ...f.frames.flatMap((frame) => ("snapshot" in frame ? [frame.snapshot] : [])));
    await patch("/session_status", { status: "in_progress", startedAt: "2026-12-14T14:26:56Z" });
    await patch("/messages", [{ id: "reply", role: "assistant", parts: [{ type: "text", text: "Done" }] }]);
    await patch("/idle_turn", { backgroundTasks: [{ id: "watcher", description: "Watch for changes" }] });
    expect(current().streaming).toBe(true);
    if (!supportsTurnIdle) {
      expect(current()).not.toHaveProperty("turnIdle");
      return;
    }
    expect(current().turnIdle).toBe(true);
    await patch("/idle_turn", null);
    expect(current()).toMatchObject({ streaming: true, turnIdle: false });
    await patch("/idle_turn", { backgroundTasks: [{ id: "watcher", description: "Watch for changes" }] });
    // Ready alone says nothing about whether the run resumed while disconnected.
    const data = { sessionId: "s", observation: { remote: false, harnessId: "agent" } };
    await send({ event: "ready", data });
    expect(current().turnIdle).toBe(true);
    await patch("/idle_turn", null);
    expect(current()).toMatchObject({ streaming: true, turnIdle: false });
  } finally {
    f.controller.abort();
    await watching;
  }
});
