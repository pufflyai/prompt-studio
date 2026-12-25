import { afterEach, expect, test } from "bun:test";
import { hostTaskModel, readModelHostFixture } from "./read-models.fixture";

const opened: Awaited<ReturnType<typeof readModelHostFixture>>[] = [];
const fixture = async (externalInputs = false) => {
  const f = await readModelHostFixture({ externalInputs });
  opened.push(f);
  return f;
};
afterEach(async () => {
  for (const f of opened.splice(0)) await f.close();
});

for (const mode of ["close", "abort"] as const)
  test(`watch ${mode} before initial readiness settles every lifecycle promise without delivery`, async () => {
    const f = await fixture();
    const prepared = await f.prepare();
    const models = f.records.forReadModels(f.owner);
    const signal = new AbortController();
    const values: unknown[] = [];
    const errors: unknown[] = [];
    const watch = models.watch(
      { binding: prepared.binding, plan: "all" },
      { next: (value) => values.push(value), error: (error) => errors.push(error) },
      { signal: signal.signal },
    );
    const closing = mode === "close" ? watch.close() : watch.closed;
    if (mode === "abort") signal.abort(new Error("cancel before readiness"));
    await expect(watch.ready).rejects.toThrow();
    await closing;
    expect(values).toEqual([]);
    expect(errors).toEqual([]);
    const selected = await models.select({ binding: prepared.binding, plan: "all" });
    expect((await models.project({ selection: selected.selection })).rows).toEqual([]);
  });

test("cancelling one input refresh waiter preserves an uncancelled reader and watch sharing that binding", async () => {
  const f = await fixture(true);
  await f.configure(f.owner, [
    { ...hostTaskModel, inputs: { statuses: { type: "array", source: { setting: "workflow.statuses" } } } },
  ]);
  await f.configureInputs(f.owner, { statuses: ["todo", "done"] });
  await f.seed(f.owner, "one", { id: "one", status: "done", position: "a" });
  const models = f.records.forReadModels(f.owner);
  const prepared = await models.prepare({ bundle: "tasks" });
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  f.delayInputCapture(async () => {
    entered.resolve();
    await release.promise;
  });
  await f.configureInputs(f.owner, { statuses: ["todo"] });
  const a = new AbortController();
  const first = models.select({ binding: prepared.binding, plan: "all" }, { signal: a.signal });
  await entered.promise;
  const second = models.select({ binding: prepared.binding, plan: "all" });
  const errors: unknown[] = [];
  const values: unknown[] = [];
  const watch = models.watch(
    { binding: prepared.binding, plan: "all" },
    { next: (value) => values.push(value), error: (error) => errors.push(error) },
  );
  try {
    await new Promise<void>((resolve) => setImmediate(resolve));
    a.abort(new Error("cancel only this select"));
    release.resolve();
    const settled = await Promise.allSettled([first, second, watch.ready]);
    expect(settled[0]).toMatchObject({ status: "rejected", reason: { message: "cancel only this select" } });
    expect(settled[1].status).toBe("fulfilled");
    expect(settled[2].status).toBe("fulfilled");
    expect(values).toHaveLength(1);
    expect(errors).toEqual([]);
  } finally {
    release.resolve();
    f.delayInputCapture();
    await watch.close();
  }
});

test("owner window and model watches share a budget and release it on abort and close", async () => {
  const f = await fixture();
  const prepared = await f.prepare();
  const api = f.records.forOwner(f.owner);
  const controller = new AbortController();
  const watch = () =>
    api.readModels.watch(
      { binding: prepared.binding, plan: "all" },
      {
        next() {},
        error(error) {
          throw error;
        },
      },
    );
  const first = watch();
  await first.ready;
  const stops = Array.from({ length: 63 }, () =>
    api.watch({ kind: "task", limit: 1 }, () => {}, { signal: controller.signal }),
  );
  expect(watch).toThrow("Records busy");
  expect(() => api.watch({ kind: "task", limit: 1 }, () => {})).toThrow("Records busy");
  controller.abort();
  for (const stop of stops) stop();
  await first.close();
  const second = watch();
  await second.ready;
  await second.close();
  await prepared.close();
});

test("concurrent preparations cannot exceed the retained binding budget and closing frees capacity", async () => {
  const f = await fixture();
  const live = [];
  try {
    for (let i = 0; i < 31; i++) live.push(await f.prepare());
    const results = await Promise.allSettled([f.prepare(), f.prepare()]);
    for (const result of results) if (result.status === "fulfilled") live.push(result.value);
    expect(live).toHaveLength(32);
    expect(results).toContainEqual(
      expect.objectContaining({ status: "rejected", reason: expect.objectContaining({ code: "records_busy" }) }),
    );
    await live.pop()!.close();
    live.push(await f.prepare());
  } finally {
    await Promise.all(live.map((binding) => binding.close()));
  }
});
