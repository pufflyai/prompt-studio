import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { historyAccount } from "./history.fixture";
import { publicationFixture } from "./publication-coordinator.fixture";

const containsError = (error: unknown, target: unknown): boolean =>
  error === target || (error instanceof AggregateError && error.errors.some((entry) => containsError(entry, target)));

test("claimed history publishes signed out while only a current first sign-in adopts other live sources", async () => {
  const state = await publicationFixture();
  try {
    await state.register("p", "bob");
    state.local.sessions.create({ id: "claimed", project_id: "p", title: "Permanent Alice history" });
    state.local.history.claim("session", "claimed", "p", historyAccount);
    state.local.sessions.create({ id: "unclaimed", project_id: "p", title: "First sign-in history" });
    await state.signIn(null);
    const coordinator = await state.coordinator();
    await coordinator.drain();
    expect((await state.query().session("claimed"))?.row.title).toBe("Permanent Alice history");
    expect(state.local.history.owner("session", "unclaimed")).toBeNull();
    expect(state.local.history.pending().map((row) => row.id)).toEqual(["unclaimed"]);
    await state.signIn("bob");
    await coordinator.drain();
    expect(state.local.history.owner("session", "claimed")?.owner).toEqual(historyAccount);
    expect(state.local.history.owner("session", "unclaimed")?.owner.accountId).toBe("bob");
    expect(
      (await state.query({ owner: { ...historyAccount, accountId: "bob" } }).session("unclaimed"))?.row.title,
    ).toBe("First sign-in history");
    expect(state.local.history.pending()).toEqual([]);
  } finally {
    await state.close();
  }
});

test("a lost acknowledgement visits later sources before publishing the first source's newer generation", async () => {
  const state = await publicationFixture();
  try {
    state.local.sessions.create({ id: "a", project_id: "p", title: "First" });
    state.local.sessions.create({ id: "z", project_id: "p", title: "Later" });
    const captures: string[] = [];
    const acknowledgements: boolean[] = [];
    const raw = state.local.history;
    const journal = {
      ...raw,
      capture(...args: Parameters<typeof raw.capture>) {
        captures.push(args[1]);
        return raw.capture(...args);
      },
      ack(...args: Parameters<typeof raw.ack>) {
        const acknowledged = raw.ack(...args);
        acknowledgements.push(acknowledged);
        return acknowledged;
      },
    };
    const coordinator = await state.coordinator({ local: { projects: state.local.projects, history: journal } });
    let updated = false;
    state.beforeCommit(() => {
      if (updated) return;
      updated = true;
      state.local.sessions.archive("a");
      coordinator.wake();
    });
    expect(await coordinator.drain()).toEqual({ committed: 3, acknowledged: 2, skipped: 0 });
    expect(captures).toEqual(["a", "z", "a"]);
    expect(acknowledgements).toEqual([false, true, true]);
    expect((await state.query().session("a"))?.row.archived).toBe(true);
    expect(state.local.history.pending()).toEqual([]);
  } finally {
    await state.close();
  }
});

test("a failed source and a deleted unclaimed source do not hide later work or loop on a dirty failure", async () => {
  const state = await publicationFixture();
  try {
    const file = await state.file("bad-file", Buffer.from("original bytes"));
    state.local.sessions.create({ id: "a-bad", project_id: "p", title: "Retry later", session_file_id: file.id });
    state.local.sessions.create({ id: "b-deleted", project_id: "p", title: "Not adopted" });
    state.local.sessions.remove("b-deleted");
    state.local.sessions.create({ id: "z-good", project_id: "p", title: "Still visited" });
    await writeFile(file.storage_path, "changed bytes");
    const raw = state.local.history;
    const captures: string[] = [];
    let coordinator: Awaited<ReturnType<typeof state.coordinator>>;
    coordinator = await state.coordinator({
      local: {
        projects: state.local.projects,
        history: {
          ...raw,
          capture(...args) {
            captures.push(args[1]);
            return raw.capture(...args);
          },
        },
      },
      onError(error) {
        state.errors.push(error);
        coordinator.wake();
      },
    });
    const failure = await coordinator.drain().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).toContain("snapshot changed");
    expect(captures).toEqual(["a-bad", "b-deleted", "z-good"]);
    expect(state.errors).toEqual([failure]);
    expect((await state.query().session("z-good"))?.row.title).toBe("Still visited");
    expect(state.local.history.pending().map((row) => row.id)).toEqual(["a-bad", "b-deleted"]);
    expect(state.local.history.owner("session", "b-deleted")).toBeNull();
    await expectRejection(state.retire(coordinator)).toBe(failure);
  } finally {
    await state.close();
  }
});

test("a claim created during adoption lookup wins over the earlier account lease", async () => {
  const state = await publicationFixture();
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let pending: Promise<unknown> | undefined;
  try {
    await state.register("p", "bob");
    state.local.sessions.create({ id: "s", project_id: "p", title: "Claim decided while reading" });
    const lease = (await state.privateOwner())!;
    const coordinator = await state.coordinator({
      privateOwner: async () => {
        entered.resolve();
        await released.promise;
        return lease;
      },
    });
    pending = coordinator.drain();
    await entered.promise;
    const bob = { ...historyAccount, accountId: "bob" };
    state.local.history.claim("session", "s", "p", bob);
    await state.signIn(null);
    released.resolve();
    await pending;
    expect(lease.signal.aborted).toBe(true);
    expect(state.local.history.owner("session", "s")?.owner).toEqual(bob);
    expect((await state.query({ owner: bob }).session("s"))?.row.title).toBe("Claim decided while reading");
    expect(await state.query().session("s")).toBeUndefined();
  } finally {
    released.resolve();
    await pending?.catch(() => {});
    await state.close();
  }
});

test("sign-out does not cancel an already claimed publication's admitted commit", async () => {
  const state = await publicationFixture();
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let pending: Promise<unknown> | undefined;
  try {
    state.local.sessions.create({ id: "s", project_id: "p", title: "Permanent destination" });
    state.local.history.claim("session", "s", "p", historyAccount);
    const lease = (await state.privateOwner())!;
    state.beforeCommit(async () => {
      entered.resolve();
      await released.promise;
    });
    const coordinator = await state.coordinator();
    pending = coordinator.drain();
    await entered.promise;
    await state.signIn(null);
    expect(lease.signal.aborted).toBe(true);
    released.resolve();
    await pending;
    expect((await state.query().session("s"))?.row.title).toBe("Permanent destination");
    expect(state.local.history.pending()).toEqual([]);
  } finally {
    released.resolve();
    await pending?.catch(() => {});
    await state.close();
  }
});

test("closing joins a held adoption read and gates all later publication", async () => {
  const state = await publicationFixture();
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let pending: Promise<unknown> | undefined;
  try {
    state.local.sessions.create({ id: "s", project_id: "p", title: "Still local" });
    const lease = await state.privateOwner();
    const coordinator = await state.coordinator({
      privateOwner: async () => {
        entered.resolve();
        await released.promise;
        return lease;
      },
    });
    pending = coordinator.drain().catch((error: unknown) => error);
    await entered.promise;
    const closing = coordinator.close();
    expect(coordinator.close()).toBe(closing);
    let closed = false;
    void closing.then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    released.resolve();
    await closing;
    expect(await pending).toBeInstanceOf(Error);
    expect(state.local.history.owner("session", "s")).toBeNull();
    expect(state.local.history.pending()).toHaveLength(1);
    await expectRejection(coordinator.drain()).toThrow("coordinator closed");
    coordinator.wake();
    await state.retire(coordinator);
  } finally {
    released.resolve();
    await pending;
    await state.close();
  }
});

test("project freeze cancels only its admitted source and does not poison later projects or global close", async () => {
  const state = await publicationFixture();
  const entered = Promise.withResolvers<string>();
  const released = Promise.withResolvers<void>();
  let pending: Promise<unknown> | undefined;
  try {
    state.local.projects.create({ id: "q", name: "Later project" });
    await state.register("q");
    const file = await state.file("transcript", Buffer.from("Owned staged transcript"));
    state.local.sessions.create({ id: "a-held", project_id: "p", title: "Project owned", session_file_id: file.id });
    state.local.history.claim("session", "a-held", "p", historyAccount);
    state.local.sessions.create({ id: "z-later", project_id: "q", title: "Independent project" });
    state.local.history.claim("session", "z-later", "q", historyAccount);
    state.afterStage(async (_owner, operationId) => {
      entered.resolve(operationId);
      await released.promise;
    });
    const coordinator = await state.coordinator();
    pending = coordinator.drain().catch((error: unknown) => error);
    const operationId = await entered.promise;
    state.projectWork.freeze("p");
    let drained = false;
    const removal = state.projectWork.drain("p").then(() => {
      drained = true;
    });
    await Promise.resolve();
    expect(drained).toBe(false);
    released.resolve();
    await removal;
    const result = await pending;
    const retirement = await state.retire(coordinator).catch((error: unknown) => error);
    expect(state.cancellations).toEqual([operationId]);
    // stage() has already durably completed: cleanup retains that immutable version and its receipt.
    expect((await state.records.forAssets(state.owner()).getTransfer(operationId))?.status).toBe("complete");
    expect(state.local.history.pending().map((row) => row.id)).toEqual(["a-held"]);
    expect(await state.query().session("a-held")).toBeUndefined();
    expect((await state.query({ projectId: "q" }).session("z-later"))?.row.title).toBe("Independent project");
    expect({ result, errors: state.errors, retirement }).toEqual({
      result: { committed: 1, acknowledged: 1, skipped: 1 },
      errors: [],
      retirement: undefined,
    });
  } finally {
    released.resolve();
    await pending;
    await state.close();
  }
});

test("an admitted abort listener reenters the same physical close and retains throwing unsubscribe cleanup", async () => {
  const state = await publicationFixture();
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const cleanupError = new Error("Ordinary notification retirement failed");
  let pending: Promise<unknown> | undefined;
  let inner: Promise<void> | undefined;
  let innerObserved: Promise<unknown> | undefined;
  let cleanupCalls = 0;
  try {
    state.local.sessions.create({ id: "s", project_id: "p", title: "Close owned commit" });
    const coordinator = await state.coordinator({
      subscribeLocalMutations: () => () => {
        cleanupCalls++;
        throw cleanupError;
      },
    });
    state.beforeCommit(async (owner) => {
      owner.signal!.addEventListener(
        "abort",
        () => {
          inner = coordinator.close();
          innerObserved = inner.catch((error: unknown) => error);
        },
        { once: true },
      );
      entered.resolve();
      await released.promise;
    });
    coordinator.start();
    pending = coordinator.drain().catch((error: unknown) => error);
    await entered.promise;
    const outer = coordinator.close();
    const outerObserved = outer.catch((error: unknown) => error);
    released.resolve();
    await pending;
    const outerResult = await outerObserved;
    const innerResult = await innerObserved;
    const retired = await state.retire(coordinator).catch((error: unknown) => error);
    expect({ samePromise: inner === outer, outerResult, innerResult, retired, cleanupCalls }).toEqual({
      samePromise: true,
      outerResult: cleanupError,
      innerResult: cleanupError,
      retired: cleanupError,
      cleanupCalls: 1,
    });
    expect(state.errors).toEqual([cleanupError]);
    expect(state.local.history.pending()).toHaveLength(1);
    expect(await state.query().session("s")).toBeUndefined();
  } finally {
    released.resolve();
    await pending;
    await innerObserved;
    await state.close();
  }
});

test("project cancellation retains a real cleanup aggregate while a later project still publishes", async () => {
  const state = await publicationFixture();
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const cleanupError = new Error("Ordinary staged cleanup notification failed");
  let pending: Promise<unknown> | undefined;
  try {
    state.local.projects.create({ id: "q", name: "Later project" });
    await state.register("q");
    const file = await state.file("transcript", Buffer.from("Owned bytes"));
    state.local.sessions.create({ id: "a-held", project_id: "p", title: "Keep revision", session_file_id: file.id });
    state.local.sessions.create({ id: "z-later", project_id: "q", title: "Continue later project" });
    state.afterStage(async () => {
      entered.resolve();
      await released.promise;
    });
    state.afterCancel(() => {
      throw cleanupError;
    });
    const coordinator = await state.coordinator();
    pending = coordinator.drain().catch((error: unknown) => error);
    await entered.promise;
    state.projectWork.freeze("p");
    released.resolve();
    await state.projectWork.drain("p");
    const failure = await pending;
    const retired = await state.retire(coordinator).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(AggregateError);
    expect(containsError(failure, cleanupError)).toBe(true);
    expect(retired).toBe(failure);
    expect(state.errors).toEqual([failure]);
    expect((await state.query({ projectId: "q" }).session("z-later"))?.row.title).toBe("Continue later project");
    expect(state.local.history.pending().map((row) => row.id)).toEqual(["a-held"]);
  } finally {
    released.resolve();
    await pending;
    await state.close();
  }
});

test("project freeze before the admitted callback starts leaves later projects and global retirement healthy", async () => {
  const state = await publicationFixture();
  try {
    state.local.projects.create({ id: "q", name: "Later project" });
    await state.register("q");
    for (const [id, projectId] of [
      ["a-before-entry", "p"],
      ["z-later", "q"],
    ]) {
      state.local.sessions.create({ id, project_id: projectId, title: "Project owned" });
      state.local.history.claim("session", id, projectId, historyAccount);
    }
    const entered: string[] = [];
    const projectWork: typeof state.projectWork = {
      ...state.projectWork,
      run(id, task, signal, options) {
        const running = state.projectWork.run(
          id,
          (admitted) => {
            entered.push(id);
            return task(admitted);
          },
          signal,
          options,
        );
        if (id === "p") state.projectWork.freeze(id);
        return running;
      },
    };
    const coordinator = await state.coordinator({ projectWork });
    const result = await coordinator.drain().catch((error: unknown) => error);
    const retirement = await state.retire(coordinator).catch((error: unknown) => error);
    expect(entered).toEqual(["q"]);
    expect(state.local.history.pending().map((row) => row.id)).toEqual(["a-before-entry"]);
    expect((await state.query({ projectId: "q" }).session("z-later"))?.row.title).toBe("Project owned");
    expect({ result, errors: state.errors, retirement }).toEqual({
      result: { committed: 1, acknowledged: 1, skipped: 1 },
      errors: [],
      retirement: undefined,
    });
  } finally {
    await state.close();
  }
});

test("a source gate failure after entry remains an error even when its admitted signal is aborted", async () => {
  const state = await publicationFixture();
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let pending: Promise<unknown> | undefined;
  let sourceError: unknown;
  let admitted: AbortSignal | undefined;
  try {
    state.local.projects.create({ id: "q", name: "Later project" });
    await state.register("q");
    state.local.sessions.create({ id: "a-held", project_id: "p", title: "Retain failed source" });
    state.local.sessions.create({ id: "z-later", project_id: "q", title: "Independent source" });
    state.beforeCommit(async (owner) => {
      if (owner.projectId !== "p") return;
      admitted = owner.signal;
      entered.resolve();
      await released.promise;
      try {
        state.projectWork.assertAvailable("p");
      } catch (error) {
        sourceError = error;
        throw error;
      }
    });
    const coordinator = await state.coordinator();
    pending = coordinator.drain().catch((error: unknown) => error);
    await entered.promise;
    state.projectWork.freeze("p");
    released.resolve();
    const failure = await pending;
    const retirement = await state.retire(coordinator).catch((error: unknown) => error);
    expect(admitted?.aborted).toBe(true);
    expect(sourceError).not.toBe(admitted?.reason);
    expect(failure).toBe(sourceError);
    expect(retirement).toBe(sourceError);
    expect(state.errors).toEqual([sourceError]);
    expect((await state.query({ projectId: "q" }).session("z-later"))?.row.title).toBe("Independent source");
    expect(state.local.history.pending().map((row) => row.id)).toEqual(["a-held"]);
  } finally {
    released.resolve();
    await pending;
    await state.close();
  }
});

test("injected local completion hints coalesce and retire without admitting hidden or blocked projects", async () => {
  const state = await publicationFixture();
  try {
    state.local.sessions.create({ id: "s", project_id: "p", title: "Hidden first" });
    const coordinator = await state.coordinator();
    expect(state.subscriptions).toBe(0);
    expect(state.local.history.owner("session", "s")).toBeNull();
    state.projectWork.hide("p");
    coordinator.start();
    coordinator.start();
    expect(state.subscriptions).toBe(1);
    await coordinator.drain();
    expect(state.local.history.owner("session", "s")).toBeNull();
    state.projectWork.freeze("p");
    state.notify();
    await coordinator.drain();
    expect(state.local.history.pending()).toHaveLength(1);
    state.projectWork.release("p");
    state.notify();
    state.notify();
    await coordinator.drain();
    expect(state.local.history.pending()).toEqual([]);
    await state.retire(coordinator);
    expect(state.subscriptions).toBe(0);
    state.local.sessions.archive("s");
    state.notify();
    expect(state.local.history.pending()).toHaveLength(1);
  } finally {
    await state.close();
  }
});

test("offline project history and signed-out edits resume from the durable journal after manager reopen", async () => {
  const state = await publicationFixture();
  try {
    state.local.projects.create({ id: "offline", name: "Never connected" });
    await state.register("offline");
    state.local.sessions.create({ id: "s", project_id: "offline", title: "Offline session" });
    const first = await state.coordinator();
    await first.drain();
    await state.retire(first);
    await state.signIn(null);
    state.local.sessions.archive("s");
    await state.reopen();
    await state.register("offline");
    const restarted = await state.coordinator();
    await restarted.drain();
    expect(state.local.history.pending()).toEqual([]);
    expect(state.local.history.owner("session", "s")?.owner).toEqual(historyAccount);
    expect((await state.query({ projectId: "offline" }).session("s"))?.row.archived).toBe(true);
  } finally {
    await state.close();
  }
});

test("source failure, throwing observer and notification retirement errors all remain observable", async () => {
  const state = await publicationFixture();
  const sourceError = new Error("Ordinary commit unavailable");
  const observerError = new Error("Host observer unavailable");
  const cleanupError = new Error("Notification retirement unavailable");
  const observed: unknown[] = [];
  try {
    state.local.sessions.create({ id: "s", project_id: "p", title: "Keep revision" });
    state.beforeCommit(() => {
      throw sourceError;
    });
    const coordinator = await state.coordinator({
      subscribeLocalMutations: () => () => {
        throw cleanupError;
      },
      onError(error) {
        observed.push(error);
        throw observerError;
      },
    });
    coordinator.start();
    const failure = await coordinator.drain().catch((error: unknown) => error);
    expect(containsError(failure, sourceError)).toBe(true);
    expect(containsError(failure, observerError)).toBe(true);
    const closing = state.retire(coordinator).catch((error: unknown) => error);
    const retired = await closing;
    expect(containsError(retired, sourceError)).toBe(true);
    expect(containsError(retired, observerError)).toBe(true);
    expect(containsError(retired, cleanupError)).toBe(true);
    expect(observed).toEqual([sourceError, cleanupError]);
    expect(state.local.history.pending()).toHaveLength(1);
    expect(await state.query().session("s")).toBeUndefined();
  } finally {
    await state.close();
  }
});

test("metadata keyset pages seek past a full skipped page to a later claimed source", async () => {
  const state = await publicationFixture();
  try {
    for (let index = 0; index < 200; index++)
      state.local.sessions.create({ id: `a-${String(index).padStart(3, "0")}`, project_id: "p", title: "Unclaimed" });
    state.local.sessions.create({ id: "z-claimed", project_id: "p", title: "Beyond the page" });
    state.local.history.claim("session", "z-claimed", "p", historyAccount);
    await state.signIn(null);
    const raw = state.local.history;
    const pages: number[] = [];
    const coordinator = await state.coordinator({
      local: {
        projects: state.local.projects,
        history: {
          ...raw,
          pending(limit, after) {
            const page = raw.pending(limit, after);
            pages.push(page.length);
            return page;
          },
        },
      },
    });
    expect(await coordinator.drain()).toEqual({ committed: 1, acknowledged: 1, skipped: 200 });
    expect(pages).toEqual([200, 1, 0]);
    expect((await state.query().session("z-claimed"))?.row.title).toBe("Beyond the page");
    expect(state.local.history.pending()).toHaveLength(200);
    expect(state.local.history.owner("session", "a-000")).toBeNull();
  } finally {
    await state.close();
  }
});

test("the coordinator publishes captured transcript, queue and workspace log through actual private assets", async () => {
  const state = await publicationFixture();
  try {
    const transcript = Buffer.from("A durable offline transcript");
    const logBytes = Buffer.from("Workspace started\n");
    const file = await state.file("transcript", transcript);
    const log = await state.file("startup-log", logBytes);
    state.local.workspaces.create({
      id: "w",
      project_id: "p",
      name: "Workspace",
      workspace_shorthand: "WS1",
      startup_log_file_id: log.id,
    });
    state.local.sessions.createQueued({
      id: "s",
      project_id: "p",
      workspace_id: "w",
      title: "Session",
      session_file_id: file.id,
      prompt: "Continue",
      model: "model",
    });
    const coordinator = await state.coordinator();
    expect(await coordinator.drain()).toEqual({ committed: 2, acknowledged: 2, skipped: 0 });
    const history = state.query();
    expect(await new Response(await history.transcript("s")).text()).toBe(transcript.toString());
    expect(await new Response(await history.startupLog("w")).text()).toBe(logBytes.toString());
    expect((await history.queue("s")).map((request) => request.prompt)).toEqual(["Continue"]);
    expect(state.local.history.pending()).toEqual([]);
  } finally {
    await state.close();
  }
});

test("close preserves an asset cleanup failure while still joining the physical source operation", async () => {
  const state = await publicationFixture();
  const entered = Promise.withResolvers<string>();
  const released = Promise.withResolvers<void>();
  const cleanupError = new Error("Ordinary asset cleanup notification failed");
  let pending: Promise<unknown> | undefined;
  try {
    const file = await state.file("transcript", Buffer.from("Owned bytes"));
    state.local.sessions.create({ id: "s", project_id: "p", title: "Retain retry", session_file_id: file.id });
    state.afterStage(async (_owner, operationId) => {
      entered.resolve(operationId);
      await released.promise;
    });
    state.afterCancel(() => {
      throw cleanupError;
    });
    const coordinator = await state.coordinator();
    pending = coordinator.drain().catch((error: unknown) => error);
    const operationId = await entered.promise;
    const closing = state.retire(coordinator).catch((error: unknown) => error);
    released.resolve();
    const failure = await pending;
    const retired = await closing;
    expect(failure).toBeInstanceOf(AggregateError);
    expect(containsError(failure, cleanupError)).toBe(true);
    expect(retired).toBe(failure);
    expect(state.errors).toEqual([failure]);
    expect(state.cancellations).toEqual([operationId]);
    expect(state.local.history.pending()).toHaveLength(1);
    expect(await state.query().session("s")).toBeUndefined();
  } finally {
    released.resolve();
    await pending;
    await state.close();
  }
});

test("automation cancellation after a local write cannot cancel its independent history publication", async () => {
  const state = await publicationFixture();
  try {
    const coordinator = await state.coordinator();
    coordinator.start();
    await coordinator.drain();
    const command = new AbortController();
    await state.projectWork.run(
      "p",
      async () => {
        state.local.sessions.create({ id: "created", project_id: "p", title: "Committed before cancellation" });
        state.local.history.claim("session", "created", "p", historyAccount);
        state.notify();
        command.abort(new DOMException("Command cancelled", "AbortError"));
        await coordinator.drain();
      },
      command.signal,
    );
    await state.retire(coordinator);
    expect(state.errors).toEqual([]);
    expect(state.local.history.pending()).toEqual([]);
    expect((await state.query().session("created"))?.row.title).toBe("Committed before cancellation");
  } finally {
    await state.close();
  }
});
