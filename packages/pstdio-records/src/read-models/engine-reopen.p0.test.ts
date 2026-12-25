import { afterEach, expect, spyOn, test } from "bun:test";
import { compileModelBundle } from "./compiler";
import { modelFixture, ticketModel } from "./engine.fixture";
import { modelTable } from "./sql";

const opened: Awaited<ReturnType<typeof modelFixture>>[] = [];
const fixture = async () => {
  const f = await modelFixture(
    Array.from({ length: 7 }, (_, index) => ({
      id: `T${index}`,
      position: String(index),
      status: "todo",
      body: "cache-reuse-probe",
    })),
  );
  opened.push(f);
  return f;
};
afterEach(async () => {
  for (const f of opened.splice(0)) await f.close();
});

const observeSourceDecoding = () => {
  let decoded = 0;
  const parse = JSON.parse;
  const spy = spyOn(JSON, "parse").mockImplementation((text, reviver) => {
    if (text.includes('"cache-reuse-probe"')) decoded++;
    return parse(text, reviver);
  });
  return { count: () => decoded, close: () => spy.mockRestore() };
};

test("clean reopen reuses the admitted index without opening source value bodies and expires old read tokens", async () => {
  const f = await fixture();
  const prepared = await f.prepare();
  const prior = await f.engine.select({ binding: prepared.binding, plan: "all" });
  await f.reopen();
  const decoding = observeSourceDecoding();
  try {
    const binding = await f.prepare();
    const selected = await f.engine.select({ binding: binding.binding, plan: "all" });
    expect((await f.engine.project({ selection: selected.selection })).rows).toHaveLength(7);
    expect(decoding.count()).toBe(0);
    await expect(f.engine.validate({ at: prior.at })).rejects.toThrow("model_read_stale");
  } finally {
    decoding.close();
  }
});

test("an unopened admitted model repairs only the changed source body on reopen", async () => {
  const f = await fixture();
  await f.prepare();
  await f.engine.close();
  await f.put("planner:000003", { id: "T3", position: "3", status: "done", body: "cache-reuse-probe" });
  await f.reopen();
  const decoding = observeSourceDecoding();
  try {
    const binding = await f.prepare();
    const selected = await f.engine.select({ binding: binding.binding, plan: "all" });
    const rows = (await f.engine.project({ selection: selected.selection })).rows;
    expect(rows.find((row) => row.id === "planner:000003")?.fields.status).toBe("done");
    expect(decoding.count()).toBe(1);
  } finally {
    decoding.close();
  }
});

test("reopening a cached input profile during bounded retirement restores the complete selection", async () => {
  const f = await modelFixture(
    Array.from({ length: 701 }, (_, index) => ({
      id: `T${index}`,
      position: String(index).padStart(6, "0"),
      status: "todo",
      archived: false,
    })),
  );
  opened.push(f);
  await f.prepare();
  await f.reopen();
  const old = compileModelBundle("planner", ticketModel, { statuses: ["todo", "done"] }).models.tickets;
  const replacement = f.engine.prepare({ bundle: "tickets", parameters: { statuses: ["different"] } });
  const completion = replacement.then(
    () => "complete",
    () => "failed",
  );
  for (;;) {
    const row = f.store.idx.db.query(`SELECT count(*) AS n FROM ${modelTable(old.id)}`).get() as { n: number };
    if (row.n > 0 && row.n < 701) break;
    const progress = await Promise.race([
      completion,
      new Promise<"turn">((resolve) => setImmediate(() => resolve("turn"))),
    ]);
    if (progress !== "turn") throw new Error("Replacement completed without the bounded retirement boundary");
  }
  const reopened = await f.prepare();
  await replacement;
  const selected = await f.engine.select({ binding: reopened.binding, plan: "active", args: { status: "todo" } });
  expect((await f.engine.summarize({ selection: selected.selection, summary: "total" })).count).toBe(701);
});
