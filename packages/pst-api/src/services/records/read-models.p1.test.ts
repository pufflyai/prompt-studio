import { afterEach, expect, test } from "bun:test";
import type { RecordModelWindow } from "pstdio-api-contracts/extension-kernel";
import { hostTaskModel, readModelHostFixture } from "./read-models.fixture";

const opened: Awaited<ReturnType<typeof readModelHostFixture>>[] = [];
const fixture = async (options?: Parameters<typeof readModelHostFixture>[0]) => {
  const f = await readModelHostFixture(options);
  opened.push(f);
  return f;
};
afterEach(async () => {
  for (const f of opened.splice(0)) await f.close();
});
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

test("the actual manager projects and summarizes its SQLite records and supplies a usable same-owner observation", async () => {
  const f = await fixture();
  await f.seed(f.owner, "one", { id: "one", status: "todo", position: "a", points: 2 });
  const models = f.records.forReadModels(f.owner);
  const prepared = await f.prepare();
  const selected = await models.select({ binding: prepared.binding, plan: "all" });
  expect((await models.project({ selection: selected.selection })).rows).toEqual([
    { id: "one", fields: { logical: "one", status: "todo", position: "a", points: 2 } },
  ]);
  expect((await models.summarize({ selection: selected.selection, summary: "groups" })).groups).toEqual([
    { values: ["todo"], count: 1, metrics: { sum: 2 } },
  ]);
  expect(
    (
      await f.records.forOwner(f.owner).commit({
        operationId: "from-model-observation",
        conditional: true,
        observed: selected.observed,
        edits: [{ id: "one", kind: "task", set: { "/status": "done" } }],
      })
    ).state,
  ).toBe("saved-locally");
  await expect(models.validate({ at: selected.at })).rejects.toThrow("model_read_stale");
  await prepared.close();
});

test("cached controllers preserve owner, project and private-account boundaries", async () => {
  const f = await fixture();
  const otherOwner = { ...f.owner, ownerId: "ext.other" };
  const otherProject = { ...f.owner, projectId: "q" };
  const privateOwner = {
    ...f.owner,
    space: { type: "private" as const, userId: JSON.stringify(["https://manager/path", "account-a"]) },
  };
  for (const [index, owner] of [f.owner, otherOwner, otherProject, privateOwner].entries()) {
    await f.configure(owner);
    await f.seed(owner, "same", { id: "same", position: "a", status: index === 0 ? "todo" : "done" });
  }
  const a = await f.prepare();
  const selected = await f.records.forReadModels(f.owner).select({ binding: a.binding, plan: "all" });
  for (const owner of [otherOwner, otherProject, privateOwner]) {
    const models = f.records.forReadModels(owner);
    const prepared = await f.prepare(owner);
    const current = await models.select({ binding: prepared.binding, plan: "all" });
    expect((await models.project({ selection: current.selection })).rows[0].fields.status).toBe("done");
    await expect(models.project({ selection: selected.selection })).rejects.toThrow("model_read_stale");
  }
  expect(
    (
      await f.records.forReadModels(f.owner).project({
        selection: (await f.records.forReadModels(f.owner).select({ binding: a.binding, plan: "all" })).selection,
      })
    ).rows[0].fields.status,
  ).toBe("todo");
});

test("watch readiness and borrowed preparation survive unchanged projected bytes and stop after closure", async () => {
  const f = await fixture();
  await f.seed(f.owner, "one", { id: "one", status: "todo", position: "a" });
  const models = f.records.forReadModels(f.owner);
  const prepared = await f.prepare();
  const windows: (RecordModelWindow & { seq: number })[] = [];
  const changed = Promise.withResolvers<void>();
  const errors: unknown[] = [];
  const watch = models.watch(
    { binding: prepared.binding, plan: "all", fields: ["status"] },
    {
      next(window) {
        windows.push(window);
        if (windows.length === 2) changed.resolve();
      },
      error(error) {
        errors.push(error);
      },
    },
  );
  await watch.ready;
  expect(windows).toHaveLength(1);
  await prepared.close();
  await f.records
    .forOwner(f.owner)
    .commit({ operationId: "body-only", edits: [{ id: "one", kind: "task", set: { "/unprojected": true } }] });
  await changed.promise;
  expect(windows[1].rows).toEqual(windows[0].rows);
  expect(windows[1].at).not.toBe(windows[0].at);
  expect(windows[1].seq).toBe(2);
  await watch.close();
  await watch.closed;
  await f.records
    .forOwner(f.owner)
    .commit({ operationId: "after-watch", edits: [{ id: "one", kind: "task", set: { "/status": "done" } }] });
  await turn();
  expect(windows).toHaveLength(2);
  expect(errors).toEqual([]);
});

test("normalized declaration revision changes expire a pinned read instead of relabeling its prepared data", async () => {
  const f = await fixture();
  await f.seed(f.owner, "one", { id: "one", status: "todo", position: "a" });
  const models = f.records.forReadModels(f.owner);
  const prepared = await f.prepare();
  const selected = await models.select({ binding: prepared.binding, plan: "all" });
  await f.configure(f.owner, [{ ...hostTaskModel, version: 2 }]);
  await expect(models.project({ selection: selected.selection })).rejects.toThrow("model_read_stale");
  const fresh = await f.prepare();
  expect(
    (await models.project({ selection: (await models.select({ binding: fresh.binding, plan: "all" })).selection }))
      .rows,
  ).toHaveLength(1);
});

test("a declared external input without its real owner fails without fabricated option data", async () => {
  const f = await fixture();
  await f.configure(f.owner, [
    { ...hostTaskModel, inputs: { statuses: { type: "array", source: { setting: "workflow.statuses" } } } },
  ]);
  await expect(f.records.forReadModels(f.owner).prepare({ bundle: "tasks" })).rejects.toThrow("model_source_changed");
  expect(await f.records.forOwner(f.owner).count({ kind: "task" })).toBe(0);
});

test("manager shutdown waits for its admitted immutable declaration file lease", async () => {
  const f = await fixture();
  await f.prepare();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  f.delayDeclarationClose(async () => {
    entered.resolve();
    await release.promise;
  });
  let finished = false;
  const closing = f.records.close().then(() => {
    finished = true;
  });
  try {
    await entered.promise;
    await turn();
    expect(finished).toBe(false);
  } finally {
    release.resolve();
    await closing;
  }
  expect(finished).toBe(true);
  await expect(
    f.records.forReadModels(f.owner).prepare({ bundle: "tasks", parameters: { statuses: [] } }),
  ).rejects.toThrow("closed");
});

test("a watch reports an ineligible immutable declaration instead of retrying it forever", async () => {
  const f = await fixture();
  await f.seed(f.owner, "one", { id: "one", status: "todo", position: "a" });
  const models = f.records.forReadModels(f.owner);
  const prepared = await f.prepare();
  const failure = Promise.withResolvers<unknown>();
  const watch = models.watch({ binding: prepared.binding, plan: "all" }, { next() {}, error: failure.resolve });
  await watch.ready;
  await f.configure(f.owner, [{ ...hostTaskModel, version: 2 }]);
  expect(await failure.promise).toMatchObject({ code: "model_source_changed" });
  await watch.closed;
});

test("an owning input revision expires pinned data and refreshes the exact prepared enum profile", async () => {
  const f = await fixture({ externalInputs: true });
  await f.configure(f.owner, [
    { ...hostTaskModel, inputs: { statuses: { type: "array", source: { setting: "workflow.statuses" } } } },
  ]);
  await f.configureInputs(f.owner, { statuses: ["todo", "done"] });
  await f.seed(f.owner, "one", { id: "one", status: "done", position: "a", points: 2 });
  const models = f.records.forReadModels(f.owner);
  const prepared = await models.prepare({ bundle: "tasks" });
  const initial = await models.select({ binding: prepared.binding, plan: "all" });
  expect((await models.summarize({ selection: initial.selection, summary: "groups" })).groups).toEqual([
    { values: ["done"], count: 1, metrics: { sum: 2 } },
  ]);
  await f.configureInputs(f.owner, { statuses: ["todo"] });
  await expect(models.project({ selection: initial.selection })).rejects.toThrow("model_read_stale");
  const refreshed = await models.select({ binding: prepared.binding, plan: "all" });
  expect((await models.summarize({ selection: refreshed.selection, summary: "groups" })).groups).toEqual([
    { values: [null], count: 1, metrics: { sum: 2 } },
  ]);
  expect(refreshed.at).not.toBe(initial.at);
});

test("per-call cancellation drains an already admitted input file without closing the shared controller", async () => {
  const f = await fixture({ externalInputs: true });
  await f.configure(f.owner, [
    { ...hostTaskModel, inputs: { statuses: { type: "array", source: { setting: "workflow.statuses" } } } },
  ]);
  await f.configureInputs(f.owner, { statuses: ["todo"] });
  const entered = Promise.withResolvers<void>();
  const returnSnapshot = Promise.withResolvers<void>();
  const closing = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  f.delayInputCapture(async () => {
    entered.resolve();
    await returnSnapshot.promise;
  });
  f.delayInputClose(async () => {
    closing.resolve();
    await release.promise;
  });
  const aborted = new AbortController();
  let settled = false;
  const models = f.records.forReadModels(f.owner);
  const pending = models.prepare({ bundle: "tasks" }, { signal: aborted.signal });
  void pending.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  try {
    await entered.promise;
    aborted.abort(new Error("cancel this model read"));
    returnSnapshot.resolve();
    await closing.promise;
    await turn();
    expect(settled).toBe(false);
  } finally {
    returnSnapshot.resolve();
    release.resolve();
  }
  await expect(pending).rejects.toThrow("cancel this model read");
  f.delayInputCapture();
  f.delayInputClose();
  const prepared = await models.prepare({ bundle: "tasks" });
  expect(
    await models.project({ selection: (await models.select({ binding: prepared.binding, plan: "all" })).selection }),
  ).toMatchObject({ rows: [] });
});
