import { expect, spyOn, test } from "bun:test";
import type { RecordReadModels } from "pstdio-api-contracts/extension-kernel";
import { coreItemReference } from "../../records/references";
import { historyItemId } from "./identity";
import { workspaceReadsFixture } from "./workspace-reads.fixture";

type Fixture = Awaited<ReturnType<typeof workspaceReadsFixture>>;
const holdAfter = (f: Fixture, method: "project" | "validate", cleanupFailure?: Error) => {
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const original = f.state.manager.records.forReadModels.bind(f.state.manager.records);
  let first = true;
  let active: AbortSignal | undefined;
  let reported = false;
  const pause = async <T>(job: Promise<T>) => {
    const value = await job;
    if (first) {
      first = false;
      entered.resolve();
      await released.promise;
    }
    return value;
  };
  const spy = spyOn(f.state.manager.records, "forReadModels").mockImplementation((owner) => {
    const actual = original(owner);
    return {
      ...actual,
      async prepare(request, options) {
        const prepared = await actual.prepare(request, options);
        return {
          ...prepared,
          async close() {
            await prepared.close();
            if (cleanupFailure && !reported) {
              reported = true;
              throw cleanupFailure;
            }
          },
        };
      },
      project: (request, options) => {
        active = options?.signal;
        return method === "project" ? pause(actual.project(request, options)) : actual.project(request, options);
      },
      validate: (request, options) =>
        method === "validate" ? pause(actual.validate(request, options)) : actual.validate(request, options),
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

test("a source edit during selected body work rejects the original window instead of delivering an old DTO", async () => {
  const f = await workspaceReadsFixture();
  const held = holdAfter(f, "project");
  try {
    const snapshot = await f.snapshot("remote");
    const read = f.reader().getWorkspaceByShorthand("p", "WS1");
    const outcome = read.catch((error: unknown) => error);
    await held.entered;
    await snapshot.put({ ...snapshot.value, row: { ...snapshot.value.row, deleted_at: "removed" } });
    held.release();
    expect(await outcome).toMatchObject({ code: "model_read_stale" });
  } finally {
    held.release();
    held.restore();
    await f.close();
  }
});

test("delivery waits for the shared pending identity authority and accepts a settled same-principal refresh", async () => {
  const f = await workspaceReadsFixture();
  const held = holdAfter(f, "project");
  let status: ReturnType<Fixture["holdStatus"]> | undefined;
  try {
    await f.snapshot("remote");
    let delivered = false;
    const read = f
      .reader()
      .getWorkspace("remote", "p")
      .then((value) => {
        delivered = true;
        return value;
      });
    status = undefined;
    await held.entered;
    status = f.holdStatus();
    await status.entered;
    held.release();
    await Promise.resolve();
    await Promise.resolve();
    expect(delivered).toBe(false);
    status.release();
    expect(await read).toMatchObject({ id: "remote" });
    expect(f.nativeWatches).toBe(1);
  } finally {
    status?.release();
    held.release();
    held.restore();
    await f.close();
  }
});

test("an accepted principal switch during body delivery cannot expose the previous account's DTO", async () => {
  const f = await workspaceReadsFixture();
  const held = holdAfter(f, "project");
  let status: ReturnType<Fixture["holdStatus"]> | undefined;
  try {
    await f.snapshot("remote");
    const read = f.reader().getWorkspace("remote", "p");
    await held.entered;
    status = f.holdStatus("bob");
    await status.entered;
    status.release();
    await f.identity.read();
    held.release();
    expect(await read).toBeNull();
  } finally {
    status?.release();
    held.release();
    held.restore();
    await f.close();
  }
});

test("the synchronous final fence catches a mutation after actual asynchronous read validation", async () => {
  const f = await workspaceReadsFixture();
  const held = holdAfter(f, "validate");
  try {
    const snapshot = await f.snapshot("remote");
    const read = f
      .reader()
      .getWorkspace("remote", "p")
      .catch((error: unknown) => error);
    await held.entered;
    await snapshot.put({ ...snapshot.value, row: { ...snapshot.value.row, name: "changed" } });
    held.release();
    expect(await read).toMatchObject({ code: "model_read_stale" });
  } finally {
    held.release();
    held.restore();
    await f.close();
  }
});

test("the original read-at survives actual asynchronous anchor assembly", async () => {
  const f = await workspaceReadsFixture();
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const history = f.state.manager.core.history;
  const original = history.readHistoryAnchors.bind(history);
  const spy = spyOn(history, "readHistoryAnchors").mockImplementation(async (query, options) => {
    const anchors = await original(query, options);
    entered.resolve();
    await released.promise;
    return anchors;
  });
  try {
    const snapshot = await f.snapshot("remote");
    const read = f
      .reader()
      .getWorkspace("remote", "p")
      .catch((error: unknown) => error);
    await entered.promise;
    const target = coreItemReference("core", "history-workspace", historyItemId("workspace", "other", "target"));
    await snapshot.records.commit({
      operationId: crypto.randomUUID(),
      edits: [
        {
          id: snapshot.recordId,
          kind: "history-workspace",
          set: {
            "/links": {
              [`context:${target.target}`]: {
                ...target.details,
                targetDeviceId: "other",
                target: { type: "workspace", extensionId: "pstdio", projectId: "p", id: "target" },
              },
            },
          },
        },
      ],
    });
    released.resolve();
    expect(await read).toMatchObject({ code: "model_read_stale" });
  } finally {
    released.resolve();
    spy.mockRestore();
    await f.close();
  }
});

test.each([
  "empty",
  "ambiguous",
] as const)("a %s shorthand window is validated after a concurrent rename or terminal deletion", async (window) => {
  const f = await workspaceReadsFixture();
  const held = holdAfter(f, "project");
  try {
    const first = await f.snapshot("first", { shorthand: window === "empty" ? "OLD" : "WS1" });
    const second = window === "ambiguous" ? await f.snapshot("second") : undefined;
    const read = f
      .reader()
      .getWorkspaceByShorthand("p", "WS1")
      .catch((error: unknown) => error);
    await held.entered;
    if (second)
      await second.records.commit({
        operationId: crypto.randomUUID(),
        edits: [
          {
            id: second.recordId,
            kind: "history-workspace",
            delete: true,
          },
        ],
      });
    else await first.put({ ...first.value, row: { ...first.value.row, workspace_shorthand: "WS1" } });
    held.release();
    expect(await read).toMatchObject({ code: "model_read_stale" });
  } finally {
    held.release();
    held.restore();
    await f.close();
  }
});

test("identity invalidation across validate's await gap is fenced synchronously before delivery", async () => {
  const f = await workspaceReadsFixture();
  const held = holdAfter(f, "validate");
  let status: ReturnType<Fixture["holdStatus"]> | undefined;
  try {
    await f.snapshot("remote");
    const read = f
      .reader()
      .getWorkspace("remote", "p")
      .catch((error: unknown) => error);
    await held.entered;
    status = f.holdStatus();
    await status.entered;
    held.release();
    expect(await read).toMatchObject({ code: "model_read_stale" });
    status.release();
    await f.identity.read();
  } finally {
    status?.release();
    held.release();
    held.restore();
    await f.close();
  }
});

test("close gates immediately, joins admitted work and reentrant callers share one physical close", async () => {
  const f = await workspaceReadsFixture();
  const outer = new AbortController();
  const held = holdAfter(f, "project");
  try {
    await f.snapshot("remote");
    const reader = f.reader(outer.signal);
    const read = reader.getWorkspace("remote", "p").catch((error: unknown) => error);
    await held.entered;
    let finished = false;
    let reentrant: Promise<void> | undefined;
    held.signal.addEventListener(
      "abort",
      () => {
        reentrant = reader.close();
      },
      { once: true },
    );
    const close = reader.close();
    expect(reentrant).toBe(close);
    void close.then(() => {
      finished = true;
    });
    expect(reader.close()).toBe(close);
    await Promise.resolve();
    expect(finished).toBe(false);
    await expect(reader.getWorkspace("remote", "p")).rejects.toThrow("closed");
    held.release();
    await read;
    await close;
    expect(finished).toBe(true);
    expect(await f.identity.read()).toMatchObject({ accountId: "alice" });
    expect(await f.state.manager.records.forOwner(f.owner()).get("missing")).toBeUndefined();
  } finally {
    held.release();
    held.restore();
    await f.close();
  }
});

test("a genuine cleanup failure remains observable when the admitted lookup was cancelled", async () => {
  const f = await workspaceReadsFixture();
  const failure = new Error("prepared cleanup failed");
  const held = holdAfter(f, "project", failure);
  try {
    await f.snapshot("remote");
    const reader = f.reader();
    const read = reader.getWorkspace("remote", "p").catch((error: unknown) => error);
    await held.entered;
    const close = reader.close().catch((error: unknown) => error);
    held.release();
    const outcome = await read;
    expect(outcome).toBeInstanceOf(AggregateError);
    expect((outcome as AggregateError).errors).toContain(failure);
    expect(await close).toBe(outcome);
  } finally {
    held.release();
    held.restore();
    // The failed close remains memoized and was intentionally observed above.
    await expect(f.close()).rejects.toThrow("fixture cleanup failed");
  }
});

test("request cancellation and project freeze join real prepared cleanup without a borrowed-owner shutdown", async () => {
  const f = await workspaceReadsFixture();
  const held = holdAfter(f, "project");
  try {
    await f.snapshot("remote");
    const reader = f.reader();
    const abort = new AbortController();
    const reason = new Error("request cancelled");
    const read = reader.getWorkspaceByShorthand("p", "WS1", { signal: abort.signal }).catch((error: unknown) => error);
    await held.entered;
    abort.abort(reason);
    f.work.freeze("p");
    const drain = f.work.drain("p");
    held.release();
    expect(await read).toBe(reason);
    await drain;
    f.work.release("p");
    expect(await reader.getWorkspace("remote", "p")).toMatchObject({ id: "remote" });
  } finally {
    held.release();
    held.restore();
    await f.close();
  }
});
