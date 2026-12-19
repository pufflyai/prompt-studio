import { expect, spyOn, test } from "bun:test";
import type { RecordReadModels } from "pstdio-api-contracts/extension-kernel";
import { sessionReadsFixture } from "./session-reads.fixture";

type Fixture = Awaited<ReturnType<typeof sessionReadsFixture>>;
const holdAfter = (f: Fixture, method: "project" | "validate", ordinal = 1, cleanupFailure?: Error) => {
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const records = f.base.state.manager.records;
  const original = records.forReadModels.bind(records);
  let count = 0;
  let active: AbortSignal | undefined;
  let closed = false;
  const pause = async <T>(job: Promise<T>) => {
    const value = await job;
    if (++count === ordinal) {
      entered.resolve();
      await released.promise;
    }
    return value;
  };
  const spy = spyOn(records, "forReadModels").mockImplementation((owner) => {
    const actual = original(owner);
    return {
      ...actual,
      async prepare(request, options) {
        const prepared = await actual.prepare(request, options);
        return {
          ...prepared,
          async close() {
            await prepared.close();
            closed = true;
            if (cleanupFailure) throw cleanupFailure;
          },
        };
      },
      project(request, options) {
        active = options?.signal;
        return method === "project" ? pause(actual.project(request, options)) : actual.project(request, options);
      },
      validate(request, options) {
        expect(closed).toBe(true);
        return method === "validate" ? pause(actual.validate(request, options)) : actual.validate(request, options);
      },
    } satisfies RecordReadModels;
  });
  return {
    entered: entered.promise,
    release: released.resolve,
    restore: () => spy.mockRestore(),
    get signal() {
      return active!;
    },
  };
};

test.each([
  "session",
  "queue",
] as const)("a changed %s after its actual body projection invalidates the combined queue result", async (part) => {
  const f = await sessionReadsFixture();
  const held = holdAfter(f, "project", part === "session" ? 1 : 2);
  try {
    const source = await f.session("session", { queued: true });
    const read = f
      .reader()
      .queuedMessages("session", "p")
      .catch((error: unknown) => error);
    await held.entered;
    await source.records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          id: part === "session" ? source.sessionId : source.queueId,
          kind: part === "session" ? "history-session" : "history-queue",
          set: part === "session" ? { "/row/title": "changed" } : { "/requests": [] },
        },
      ],
    });
    held.release();
    expect(await read).toMatchObject({ code: "model_read_stale" });
  } finally {
    held.release();
    held.restore();
    await f.close();
  }
});

test("an empty queue still retains its session witness through terminal deletion", async () => {
  const f = await sessionReadsFixture();
  const held = holdAfter(f, "project", 2);
  try {
    const source = await f.session();
    await source.records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ id: source.queueId, kind: "history-queue", delete: true }],
    });
    const read = f
      .reader()
      .queuedMessages("session", "p")
      .catch((error: unknown) => error);
    await held.entered;
    await source.records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ id: source.sessionId, kind: "history-session", delete: true }],
    });
    held.release();
    expect(await read).toMatchObject({ code: "model_read_stale" });
  } finally {
    held.release();
    held.restore();
    await f.close();
  }
});

test.each([
  "same",
  "switch",
] as const)("queue delivery awaits shared identity authority during a %s principal refresh", async (mode) => {
  const f = await sessionReadsFixture();
  const held = holdAfter(f, "project", 2);
  let status: ReturnType<Fixture["base"]["holdStatus"]> | undefined;
  try {
    await f.session("session", { queued: true });
    let settled = false;
    const read = f
      .reader()
      .queuedMessages("session", "p")
      .then((value) => {
        settled = true;
        return value;
      });
    await held.entered;
    status = f.base.holdStatus(mode === "same" ? "alice" : "bob");
    await status.entered;
    held.release();
    await Promise.resolve();
    await Promise.resolve();
    expect(settled).toBe(false);
    status.release();
    const value = await read;
    if (mode === "switch") expect(value).toBeNull();
    else expect(value).toMatchObject({ messages: [{ parts: [{ text: "First preview" }] }] });
    expect(f.base.nativeWatches).toBe(1);
  } finally {
    status?.release();
    held.release();
    held.restore();
    await f.close();
  }
});

test("the final synchronous fence covers the await gap after validating both source witnesses", async () => {
  const f = await sessionReadsFixture();
  const held = holdAfter(f, "validate", 2);
  try {
    const source = await f.session("session", { queued: true });
    const read = f
      .reader()
      .queuedMessages("session", "p")
      .catch((error: unknown) => error);
    await held.entered;
    await source.records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ id: source.queueId, kind: "history-queue", set: { "/requests": [] } }],
    });
    held.release();
    expect(await read).toMatchObject({ code: "model_read_stale" });
  } finally {
    held.release();
    held.restore();
    await f.close();
  }
});

test("close aborts synchronously, memoizes before reentry and drains physical work while borrowers stay alive", async () => {
  const f = await sessionReadsFixture();
  const held = holdAfter(f, "project", 2);
  try {
    await f.session("session", { queued: true });
    const reader = f.reader();
    const read = reader.queuedMessages("session", "p").catch((error: unknown) => error);
    await held.entered;
    let reentrant: Promise<void> | undefined;
    held.signal.addEventListener(
      "abort",
      () => {
        reentrant = reader.close();
      },
      { once: true },
    );
    let finished = false;
    const close = reader.close();
    void close.then(() => {
      finished = true;
    });
    expect(reentrant).toBe(close);
    expect(reader.close()).toBe(close);
    await Promise.resolve();
    expect(finished).toBe(false);
    await expect(reader.getSession("session", "p")).rejects.toThrow("closed");
    held.release();
    await read;
    await close;
    expect(await f.base.identity.read()).toMatchObject({ accountId: "alice" });
    expect(await f.base.state.manager.records.forOwner(f.base.owner()).get("missing")).toBeUndefined();
  } finally {
    held.release();
    held.restore();
    await f.close();
  }
});

test("cancellation retains a real prepared cleanup failure instead of converting it to an empty queue", async () => {
  const f = await sessionReadsFixture();
  const failure = new Error("prepared cleanup failed");
  const held = holdAfter(f, "project", 2, failure);
  try {
    await f.session("session", { queued: true });
    const reader = f.reader();
    const read = reader.queuedMessages("session", "p").catch((error: unknown) => error);
    await held.entered;
    const close = reader.close().catch((error: unknown) => error);
    held.release();
    const error = await read;
    expect(error).toBe(failure);
    expect(await close).toBe(error);
  } finally {
    held.release();
    held.restore();
    await expect(f.close()).rejects.toThrow("fixture cleanup failed");
  }
});

test("source parsing and cleanup failures are both preserved after actual prepared retirement", async () => {
  const f = await sessionReadsFixture();
  const failure = new Error("prepared cleanup failed");
  const held = holdAfter(f, "project", 1, failure);
  try {
    const source = await f.session();
    await source.records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ id: source.sessionId, kind: "history-session", unset: ["/workspaceId"] }],
    });
    const reader = f.reader();
    const read = reader.getSession("session", "p").catch((error: unknown) => error);
    await held.entered;
    const close = reader.close().catch((error: unknown) => error);
    held.release();
    const error = await read;
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors).toContain(failure);
    expect((error as AggregateError).errors).toHaveLength(2);
    expect(await close).toBe(error);
  } finally {
    held.release();
    held.restore();
    await expect(f.close()).rejects.toThrow("fixture cleanup failed");
  }
});

test("request abort and actual project freeze join the admitted lookup without retiring shared owners", async () => {
  const f = await sessionReadsFixture();
  const held = holdAfter(f, "project", 2);
  try {
    await f.session("session", { queued: true });
    const reader = f.reader();
    const controller = new AbortController();
    const reason = new Error("request cancelled");
    const read = reader.queuedMessages("session", "p", { signal: controller.signal }).catch((error: unknown) => error);
    await held.entered;
    controller.abort(reason);
    f.base.work.freeze("p");
    const drain = f.base.work.drain("p");
    held.release();
    expect(await read).toBe(reason);
    await drain;
    f.base.work.release("p");
    expect(await reader.getSession("session", "p")).toMatchObject({ id: "session" });
  } finally {
    held.release();
    held.restore();
    await f.close();
  }
});

test("identity invalidation after final validation cannot deliver an old queue while status is held", async () => {
  const f = await sessionReadsFixture();
  const held = holdAfter(f, "validate", 2);
  let status: ReturnType<Fixture["base"]["holdStatus"]> | undefined;
  try {
    await f.session("session", { queued: true });
    const read = f
      .reader()
      .queuedMessages("session", "p")
      .catch((error: unknown) => error);
    await held.entered;
    status = f.base.holdStatus();
    await status.entered;
    held.release();
    expect(await read).toMatchObject({ code: "model_read_stale" });
  } finally {
    status?.release();
    held.release();
    held.restore();
    await f.close();
  }
});

test("point session delivery retains its source witness through actual anchor assembly", async () => {
  const f = await sessionReadsFixture();
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const history = f.base.state.manager.core.history;
  const original = history.readHistoryAnchors.bind(history);
  const spy = spyOn(history, "readHistoryAnchors").mockImplementation(async (query, options) => {
    const anchors = await original(query, options);
    entered.resolve();
    await released.promise;
    return anchors;
  });
  try {
    const source = await f.session();
    const read = f
      .reader()
      .getSession("session", "p")
      .catch((error: unknown) => error);
    await entered.promise;
    await source.records.commit({
      operationId: crypto.randomUUID(),
      edits: [{ id: source.sessionId, kind: "history-session", set: { "/row/title": "changed during anchors" } }],
    });
    released.resolve();
    expect(await read).toMatchObject({ code: "model_read_stale" });
  } finally {
    released.resolve();
    spy.mockRestore();
    await f.close();
  }
});
