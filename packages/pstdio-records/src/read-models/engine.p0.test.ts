import { afterEach, expect, spyOn, test } from "bun:test";
import { emptyRecord } from "../core/merge";
import { compileModelBundle } from "./compiler";
import { modelFixture, ticketModel } from "./engine.fixture";
import { modelArguments, modelQuerySpecs } from "./query";
import { modelTable } from "./sql";

const opened: Awaited<ReturnType<typeof modelFixture>>[] = [];
const fixture = async (...input: Parameters<typeof modelFixture>) => {
  const result = await modelFixture(...input);
  opened.push(result);
  return result;
};
afterEach(async () => {
  for (const result of opened.splice(0)) await result.close();
});

test("row-local plans return direct bounded windows/counts through selective and late index ranges without Core row decoding", async () => {
  const rows = Array.from({ length: 1_209 }, (_, index) => ({
    id: `T${index}`,
    status: index % 4 ? "todo" : "done",
    archived: index % 7 === 0,
    position: String(index).padStart(6, "0"),
    points: index,
    body: "body-only".repeat(500),
  }));
  const f = await fixture(rows);
  const binding = await f.prepare();
  const selected = await f.engine.select({ binding: binding.binding, plan: "active", args: { status: "todo" } });
  const expected = rows
    .map((row, index) => ({ row, id: `planner:${String(index).padStart(6, "0")}` }))
    .filter(({ row }) => row.status === "todo" && !row.archived);
  const full = spyOn(f.store.idx, "get");
  try {
    expect(await f.engine.project({ selection: selected.selection, limit: 0 })).toMatchObject({
      rows: [],
      at: selected.at,
    });
    const first = await f.engine.project({ selection: selected.selection, fields: ["logical", "position"], limit: 13 });
    expect(first.rows.map((row) => row.id)).toEqual(expected.slice(0, 13).map(({ id }) => id));
    expect(Object.keys(first.rows[0].fields)).toEqual(["logical", "position"]);
    const next = await f.engine.project({ selection: selected.selection, limit: 17, after: first.after });
    expect(next.rows.map((row) => row.id)).toEqual(expected.slice(13, 30).map(({ id }) => id));
    const late = await f.engine.project({ selection: selected.selection, limit: 37, offset: 601 });
    expect(late.rows.map((row) => row.id)).toEqual(expected.slice(601, 638).map(({ id }) => id));
    expect((await f.engine.summarize({ selection: selected.selection, summary: "total" })).count).toBe(expected.length);
    const empty = await f.engine.select({ binding: binding.binding, plan: "active", args: { status: "absent" } });
    expect((await f.engine.project({ selection: empty.selection })).rows).toEqual([]);
    expect((await f.engine.summarize({ selection: empty.selection, summary: "total" })).count).toBe(0);
    expect(full).toHaveBeenCalledTimes(0);
  } finally {
    full.mockRestore();
  }

  const compiled = compileModelBundle("planner", ticketModel, { statuses: ["todo", "done"] });
  const model = compiled.models.tickets;
  const plan = compiled.definition.plans.active;
  const args = modelArguments(plan, { status: "todo" });
  const early = modelQuerySpecs(model, plan, args, ["item"], plan.orderBy);
  const page = f.engine.query.read(early, 601);
  const after = Object.keys(page.at(-1)!)
    .filter((key) => /^k\d+$/.test(key))
    .map((key) => page.at(-1)![key]);
  const seeks = modelQuerySpecs(model, plan, args, ["item"], plan.orderBy, after);
  for (const spec of [...early, ...seeks]) {
    const details = f.engine.query
      .explain(spec)
      .map((row) => row.detail)
      .join("\n");
    expect(details).not.toContain("USE TEMP B-TREE");
    expect(details).not.toMatch(/\bitems\b/);
    expect(details).toMatch(/SEARCH rm_rows_.*USING.*INDEX/);
    expect(details).toContain("<expr>=?");
  }
  expect(
    f.engine.query
      .explain(seeks[0])
      .map((row) => row.detail)
      .join("\n"),
  ).toMatch(/tie>\?/);
});

test("joint enum groups use current options and null-last tuples, with exact nullable decimal reductions", async () => {
  const f = await fixture([
    { status: "todo", bucket: "a", points: 0.1 },
    { status: "todo", bucket: "a", points: 0.2 },
    { status: "removed", bucket: "a" },
    { status: "done", bucket: "b", points: -2 },
    { status: "done", bucket: "a", points: null },
    { status: "todo", bucket: "b", points: "bad" },
  ]);
  const binding = await f.prepare();
  const selected = await f.engine.select({ binding: binding.binding, plan: "all" });
  const summary = await f.engine.summarize({ selection: selected.selection, summary: "counts" });
  expect(summary.count).toBe(6);
  expect(summary.metrics).toEqual({ sum: -1.7, min: -2, max: 0.2 });
  expect(summary.groups).toEqual([
    { values: ["done", "a"], count: 1, metrics: { sum: 0, min: null, max: null } },
    { values: ["done", "b"], count: 1, metrics: { sum: -2, min: -2, max: -2 } },
    { values: ["todo", "a"], count: 2, metrics: { sum: 0.3, min: 0.1, max: 0.2 } },
    { values: ["todo", "b"], count: 1, metrics: { sum: 0, min: null, max: null } },
    { values: [null, "a"], count: 1, metrics: { sum: 0, min: null, max: null } },
  ]);
});

test("typed nullish digests remain equal while source edits expire pinned reads and live metadata stays current", async () => {
  const f = await fixture([{ id: "T", status: "todo", archived: false, position: "a" }]);
  const binding = await f.prepare();
  const select = () => f.engine.select({ binding: binding.binding, plan: "all" });
  const original = await select();
  const digest = async () => f.engine.summarize({ selection: (await select()).selection, summary: "counts" });
  const missing = (await digest()).fingerprint;
  await f.put("planner:000000", { id: "T", status: "todo", archived: false, position: "a", points: null });
  await expect(f.engine.project({ selection: original.selection })).rejects.toThrow("model_read_stale");
  expect((await digest()).fingerprint).toBe(missing);
  await f.put("planner:000000", { id: "T", status: "done", archived: true, position: "a", points: "invalid" });
  expect((await digest()).fingerprint).toBe(missing);
  const current = await select();
  expect((await f.engine.project({ selection: current.selection })).rows[0].fields).toEqual({
    logical: "T",
    status: "done",
    archived: true,
    position: "a",
  });
  f.store.commit({ stagedAdd: [{ owner: "planner", operation: "metadata-only", expected: [] }] });
  await f.store.durable();
  await expect(f.engine.validate({ at: current.at })).resolves.toBeUndefined();
});

test("mixed directions preserve null-last tied pages and reject a cursor with another plan shape", async () => {
  const f = await fixture([
    { position: "c", points: 2 },
    { position: "a", points: null },
    { position: "b", points: 2 },
    { position: "d" },
    { position: "a", points: 1 },
    { position: "a", points: 2 },
  ]);
  const binding = await f.prepare();
  const selected = await f.engine.select({ binding: binding.binding, plan: "descending" });
  const ids: string[] = [];
  let after: string | undefined;
  do {
    const page = await f.engine.project({ selection: selected.selection, limit: 1, after });
    ids.push(...page.rows.map((row) => row.id));
    after = page.after;
  } while (after);
  expect(ids).toEqual([5, 2, 0, 4, 1, 3].map((id) => `planner:${String(id).padStart(6, "0")}`));
  const first = await f.engine.project({ selection: selected.selection, limit: 1 });
  const other = await f.engine.select({ binding: binding.binding, plan: "all", at: selected.at });
  await expect(f.engine.project({ selection: other.selection, after: first.after })).rejects.toThrow(
    "model_read_stale",
  );
});

test("a projection SQLite failure rolls back the source, read clock and index together", async () => {
  const f = await fixture([{ status: "todo", position: "a", archived: false }]);
  const binding = await f.prepare();
  const selected = await f.engine.select({ binding: binding.binding, plan: "all" });
  const model = compileModelBundle("planner", ticketModel, { statuses: ["todo", "done"] }).models.tickets;
  f.store.idx.db.exec(
    `CREATE TRIGGER fail_projection BEFORE INSERT ON ${modelTable(model.id)} BEGIN SELECT RAISE(FAIL,'projection-write-failed'); END`,
  );
  try {
    await expect(f.put("planner:000000", { status: "done", position: "a", archived: false })).rejects.toThrow(
      "projection-write-failed",
    );
    expect(f.store.get("planner:000000")?.val.status).toBe("todo");
    await expect(f.engine.validate({ at: selected.at })).resolves.toBeUndefined();
    expect((await f.engine.project({ selection: selected.selection })).rows[0].fields.status).toBe("todo");
  } finally {
    f.store.idx.db.exec("DROP TRIGGER fail_projection");
  }
});

test("cancelled candidate preparation leaves the admitted binding usable and retires only its owned metadata", async () => {
  const f = await fixture(
    Array.from({ length: 701 }, (_, index) => ({
      id: `T${index}`,
      position: String(index),
      status: "todo",
      archived: false,
    })),
  );
  const admitted = await f.prepare();
  const selected = await f.engine.select({ binding: admitted.binding, plan: "all" });
  const controller = new AbortController();
  const candidate = f.engine.prepare(
    { bundle: "tickets", parameters: { statuses: ["different"] } },
    { signal: controller.signal },
  );
  controller.abort(new Error("candidate-cancelled"));
  await expect(candidate).rejects.toThrow("candidate-cancelled");
  expect((await f.engine.project({ selection: selected.selection, limit: 1 })).rows).toHaveLength(1);
  expect(f.store.idx.db.query("SELECT count(*) AS n FROM rm_models").get()).toEqual({ n: 1 });
  await admitted.close();
  await expect(f.engine.select({ binding: admitted.binding, plan: "all" })).rejects.toThrow("model_closed");
});

test("structured key projections and joint groups retain exact UTF-16 scalar values", async () => {
  const logical = "T\ud800\u0000😀";
  const bucket = "B\udfff\u0000\u00e9";
  const f = await fixture([{ id: logical, position: "a", status: "todo", bucket }]);
  const binding = await f.prepare();
  const selected = await f.engine.select({ binding: binding.binding, plan: "all" });
  const window = await f.engine.project({ selection: selected.selection });
  expect(window.rows[0].fields.logical).toBe(logical);
  const summary = await f.engine.summarize({ selection: selected.selection, summary: "counts" });
  expect(summary.groups[0].values).toEqual(["todo", bucket]);
});

test("an incoming epoch between the last build step and first admission cannot publish an obsolete head", async () => {
  const f = await fixture([{ id: "before", position: "a" }]);
  const storage = f.engine.storage;
  const step = storage.step.bind(storage);
  let resets = 0;
  spyOn(storage, "step").mockImplementation((model) => {
    const ready = step(model);
    if (ready && !resets) {
      resets++;
      queueMicrotask(() =>
        f.store.commit({
          meta: { epoch: 1 },
          puts: [{ ...emptyRecord("planner:000000", "planner/ticket"), val: { id: "after", position: "b" } }],
        }),
      );
    }
    return ready;
  });

  const binding = await f.prepare();
  try {
    expect(resets).toBe(1);
    const selected = await f.engine.select({ binding: binding.binding, plan: "all" });
    const window = await f.engine.project({ selection: selected.selection });
    expect(window.rows.map((row) => row.fields.logical)).toEqual(["after"]);
  } finally {
    await binding.close();
  }
});

test("continuous resets leave no published head or leaked candidate after the bounded repair", async () => {
  const f = await fixture();
  const storage = f.engine.storage;
  const step = storage.step.bind(storage);
  let resets = 0;
  const changing = spyOn(storage, "step").mockImplementation((model) => {
    const ready = step(model);
    if (ready) queueMicrotask(() => f.store.commit({ meta: { epoch: ++resets } }));
    return ready;
  });

  try {
    await expect(f.prepare()).rejects.toMatchObject({ code: "model_not_ready" });
    expect(resets).toBe(2);
    expect(f.store.idx.db.query("SELECT count(*) AS n FROM rm_heads").get()).toEqual({ n: 0 });
    expect(f.store.idx.db.query("SELECT count(*) AS n FROM rm_models").get()).toEqual({ n: 0 });
  } finally {
    changing.mockRestore();
  }
  const recovered = await f.prepare();
  await recovered.close();
});
