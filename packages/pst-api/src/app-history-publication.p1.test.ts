import { expect, test } from "bun:test";
import { writeFile } from "node:fs/promises";
import { appHistoryFixture, historyPrincipal } from "./app-history-publication.fixture";
import { expectRejection } from "./test-utils/expect-rejection";

test("startup and accepted sign-in schedule offline Records-only descriptors without another local mutation", async () => {
  const f = await appHistoryFixture(null);
  try {
    f.state.local.projects.create({ id: "offline", name: "Offline project" });
    await f.descriptor("unclaimed", "offline");
    expect(f.state.local.history.pending()).toEqual([]);
    const owner = await f.scheduler();
    await owner.start();
    expect(f.reconciled).toEqual(["offline", "p"]);
    expect(f.state.local.history.owner("workspace", "unclaimed")).toBeNull();
    const published = f.waitRecord("workspace", "unclaimed", (record) => !!record?.value.localSource, "offline");
    await f.changeIdentity("alice");
    await published.promise;
    await owner.drain();
    expect(f.state.local.history.owner("workspace", "unclaimed")?.owner).toEqual(historyPrincipal);
    expect(f.watches).toBe(1);
    await published.close();
  } finally {
    await f.close();
  }
});

test("failed publication retains revision work but does not retry from its dirty hint", async () => {
  const f = await appHistoryFixture();
  const failed = Promise.withResolvers<unknown>();
  let owner: Awaited<ReturnType<typeof f.scheduler>>;
  try {
    owner = await f.scheduler({
      onError(error) {
        f.errors.push(error);
        owner.wake();
        failed.resolve(error);
      },
    });
    await owner.start();
    const reconciled = [...f.reconciled];
    const file = await f.file("source", "[]");
    f.state.local.sessions.create({ id: "s", project_id: "p", title: "Retain retry", session_file_id: file.id });
    let reads = 0;
    f.tapLease(async () => {
      reads++;
      if (reads === 1) await f.changeIdentity();
      else await writeFile(file.storage_path, "Ordinary newer bytes");
    });
    await f.state.app.filesDBService.updateMetadata(file.id, {
      hash: file.hash!,
      size_bytes: file.size_bytes,
      updated_at: new Date().toISOString(),
    });
    const error = await failed.promise;
    await expectRejection(owner.drain()).toBe(error);
    expect(reads).toBe(2);
    expect(f.reconciled).toEqual(reconciled);
    expect(f.errors).toEqual([error]);
    expect(f.state.local.history.pending()).toHaveLength(1);
    await expectRejection(f.retire(owner)).toBe(error);
  } finally {
    await f.close();
  }
});

test("global close joins actual handoff and returns the same Promise to admitted abort listeners", async () => {
  const f = await appHistoryFixture(null);
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let starting: Promise<unknown> | undefined;
  let nested: Promise<void> | undefined;
  try {
    await f.descriptor("first");
    await f.descriptor("second");
    await f.changeIdentity("alice");
    let owner: Awaited<ReturnType<typeof f.scheduler>>;
    const projectWork: typeof f.work = {
      ...f.work,
      run(id, task, signal, options) {
        return f.work.run(
          id,
          (active) => {
            active.addEventListener(
              "abort",
              () => {
                nested = owner.close();
              },
              { once: true },
            );
            return task(active);
          },
          signal,
          options,
        );
      },
    };
    owner = await f.scheduler({ projectWork });
    let held = false;
    f.beforeCommit(async (_bound, request) => {
      if (held || !request.edits.some((edit) => "set" in edit && edit.set?.["/links"] !== undefined)) return;
      held = true;
      entered.resolve();
      await released.promise;
    });
    starting = owner.start().catch((error: unknown) => error);
    await entered.promise;
    const closing = owner.close();
    expect(nested).toBe(closing);
    let closed = false;
    void closing.then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    expect(f.identity.signal.aborted).toBe(false);
    expect(f.state.local.projects.get("p")?.id).toBe("p");
    released.resolve();
    await closing;
    await starting;
    expect(["first", "second"].filter((id) => f.state.local.history.owner("workspace", id))).toHaveLength(1);
    expect(f.subscriptions).toBe(0);
    expect(f.watches).toBe(1);
    expect(f.errors).toEqual([]);
    await f.retire(owner);
  } finally {
    released.resolve();
    await starting;
    await f.close();
  }
});

test("startup keyset pages include every local project without a relay workbench", async () => {
  const f = await appHistoryFixture(null);
  try {
    for (let index = 0; index < 200; index++)
      f.state.local.projects.create({ id: `a-${String(index).padStart(3, "0")}`, name: "Offline" });
    const owner = await f.scheduler();
    await owner.start();
    expect(f.reconciled).toHaveLength(201);
    expect(new Set(f.reconciled).size).toBe(201);
    expect(f.reconciled.at(-1)).toBe("p");
    expect(f.watches).toBe(1);
  } finally {
    await f.close();
  }
});

test("a failed project reconciliation visits later projects and waits for an external retry", async () => {
  const f = await appHistoryFixture(null);
  const failed = Promise.withResolvers<unknown>();
  const later = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let joined: Promise<unknown> | undefined;
  try {
    f.state.local.projects.create({ id: "q", name: "Later project" });
    await f.descriptor("first");
    await f.descriptor("later", "q");
    let owner: Awaited<ReturnType<typeof f.scheduler>>;
    owner = await f.scheduler({
      onError(error) {
        f.errors.push(error);
        owner.wake();
        failed.resolve(error);
      },
    });
    await owner.start();
    f.reconciled.length = 0;
    const sourceError = new Error("Ordinary handoff write unavailable");
    f.beforeCommit(async (bound, request) => {
      if (!request.edits.some((edit) => "set" in edit && edit.set?.["/links"] !== undefined)) return;
      if (bound.projectId === "p") throw sourceError;
      later.resolve();
      await released.promise;
    });
    await f.changeIdentity("alice");
    expect(await failed.promise).toBe(sourceError);
    await later.promise;
    joined = owner.drain().catch((error: unknown) => error);
    released.resolve();
    expect(await joined).toBe(sourceError);
    expect(f.reconciled).toEqual(["p", "q"]);
    expect(f.errors).toEqual([sourceError]);
    expect(f.state.local.history.owner("workspace", "later")?.owner).toEqual(historyPrincipal);
    await expectRejection(f.retire(owner)).toBe(sourceError);
  } finally {
    released.resolve();
    await joined;
    await f.close();
  }
});

test("actual local completions publish without reconciling all projects on edits or idle same-principal refresh", async () => {
  const f = await appHistoryFixture();
  try {
    await f.state.app.sessionsDBService.create({
      id: "s",
      project_id: "p",
      title: "Local source",
      agent: "fixture.agent",
    });
    const owner = await f.scheduler();
    await owner.start();
    expect(f.subscriptions).toBe(1);
    const reconciled = [...f.reconciled];
    const published = f.waitRecord("session", "s", (record) => record?.value.archived === true);
    await f.state.app.sessionsDBService.archive("s");
    expect((await published.promise)?.value.archived).toBe(true);
    await owner.drain();
    expect(f.reconciled).toEqual(reconciled);
    const version = f.identity.version;
    const revision = f.identity.revision;
    await f.changeIdentity();
    await owner.drain();
    expect(f.identity.version).toBe(version);
    expect(f.identity.revision).not.toBe(revision);
    expect(f.reconciled).toEqual(reconciled);
    expect(f.watches).toBe(1);
    await published.close();
    await f.retire(owner);
    expect(f.subscriptions).toBe(0);
  } finally {
    await f.close();
  }
});

test("a same-principal lease invalidation during publication gets a child-only healthy followup without another mutation", async () => {
  const f = await appHistoryFixture();
  try {
    const owner = await f.scheduler();
    await owner.start();
    const reconciled = [...f.reconciled];
    const file = await f.file("source", "[]");
    f.state.local.sessions.create({ id: "s", project_id: "p", title: "Publication only", session_file_id: file.id });
    let reads = 0;
    let invalidated = false;
    let retained = false;
    const accepted = f.identity.version;
    f.tapLease(async (lease) => {
      reads++;
      if (reads === 1) {
        await f.changeIdentity();
        invalidated = lease?.signal.aborted === true;
      } else {
        retained =
          f.state.local.history.owner("session", "s") === null && !!f.state.local.history.change("session", "s");
      }
    });
    const published = f.waitRecord("session", "s", (record) => !!record?.value.row);
    await f.state.app.filesDBService.updateMetadata(file.id, {
      hash: file.hash!,
      size_bytes: file.size_bytes,
      updated_at: new Date().toISOString(),
    });
    expect((await published.promise)?.value.row).toMatchObject({ title: "Publication only" });
    await owner.drain();
    expect(invalidated).toBe(true);
    expect(retained).toBe(true);
    expect(reads).toBe(2);
    expect(f.identity.version).toBe(accepted);
    expect(f.reconciled).toEqual(reconciled);
    expect(f.state.local.history.pending()).toEqual([]);
    await published.close();
  } finally {
    await f.close();
  }
});

test("a reconcile revision change completes later projects before revisiting skipped Records-only adoption", async () => {
  const f = await appHistoryFixture(null);
  const entered = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  try {
    f.state.local.projects.create({ id: "q", name: "Offline project" });
    await f.descriptor("first");
    await f.descriptor("second");
    await f.descriptor("later", "q");
    const owner = await f.scheduler();
    await owner.start();
    f.reconciled.length = 0;
    let held = false;
    f.beforeCommit(async (bound, request) => {
      if (
        held ||
        bound.projectId !== "p" ||
        !request.edits.some((edit) => "set" in edit && edit.set?.["/links"] !== undefined)
      )
        return;
      held = true;
      entered.resolve();
      await released.promise;
    });
    const first = f.waitRecord("workspace", "first", (row) => !!row?.value.localSource);
    const second = f.waitRecord("workspace", "second", (row) => !!row?.value.localSource);
    const later = f.waitRecord("workspace", "later", (row) => !!row?.value.localSource, "q");
    await f.changeIdentity("alice");
    await entered.promise;
    const version = f.identity.version;
    await f.changeIdentity();
    released.resolve();
    await Promise.all([first.promise, second.promise, later.promise]);
    await owner.drain();
    expect(f.identity.version).toBe(version);
    expect(f.reconciled).toEqual(["p", "q", "p", "q"]);
    expect(["first", "second"].map((id) => f.state.local.history.owner("workspace", id)?.owner)).toEqual([
      historyPrincipal,
      historyPrincipal,
    ]);
    expect(f.state.local.history.pending()).toEqual([]);
    expect(f.watches).toBe(1);
    await Promise.all([first.close(), second.close(), later.close()]);
  } finally {
    released.resolve();
    await f.close();
  }
});

test("the project gets an opaque device pointer only after private commit, and retries before acknowledging", async () => {
  const f = await appHistoryFixture();
  try {
    const history = f.state.manager.core.history;
    f.state.local.sessions.create({ id: "s", project_id: "p", title: "never shared" });
    let deny = true;
    let writes = 0;
    f.beforeCommit(async (bound, request) => {
      if (bound.space?.type === "private") return;
      if (!request.edits.some((edit) => edit.kind === "history-reference")) return;
      expect(JSON.stringify(request)).not.toContain("never shared");
      writes++;
      if (deny) throw new Error("pointer write unavailable");
    });
    const owner = await f.scheduler();
    await expect(owner.start()).rejects.toThrow("pointer write unavailable");
    expect(f.state.local.history.pending()).toHaveLength(1);
    expect(await history.reference("p", "session", "s")).toBeNull();
    deny = false;
    await owner.drain();
    expect(f.state.local.history.pending()).toHaveLength(0);
    const device = { ownerId: "alice", id: "device-a", name: expect.any(String) };
    expect(await history.reference("p", "session", "s")).toEqual({ id: "s", type: "session", device });
    expect(writes).toBe(2);
    f.state.local.sessions.archive("s");
    await owner.drain();
    expect(writes).toBe(2);
    f.state.local.sessions.remove("s");
    await owner.drain();
    expect(await history.reference("p", "session", "s")).toBeNull();
    await expect(f.retire(owner)).rejects.toThrow("pointer write unavailable");
  } finally {
    await f.close();
  }
});
