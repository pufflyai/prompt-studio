import { expect, test } from "bun:test";
import { flatten } from "../core/paths";
import type { Change, JsonObject, OrderedBatch } from "../core/types";
import { pos } from "../core/types";
import { Replica } from "../engine/replica";
import { BUCKETS } from "../store/types";
import { outcome, outcomeKey, request, requestKey, reviewFixture } from "./relation.fixture";

const change = (id: string, kind: string, value: JsonObject): Change => ({ id, kind, set: flatten(value) });
const batch = (seq: number, device: string, changes: Change[], base = 0): OrderedBatch => ({
  seq,
  device,
  counter: seq,
  saves: [{ id: `${device}:${seq}`, device, base, at: 0, changes }],
});

test("real optimistic refusal, ordered tombstone and adopted/reset source phases preserve current canonical pairs", async () => {
  const f = await reviewFixture();
  try {
    const replica = new Replica({ store: f.store, device: "B", schema: f.store.schema });
    replica.applyBatches([
      batch(1, "A", [
        change(requestKey("R"), "planner/review-request", request("R")),
        change(outcomeKey("R"), "planner/review-outcome", outcome({ confirmed: false })),
      ]),
    ]);
    const bound = await f.prepare();
    const fields = async () => {
      const selected = await f.engine.select({ binding: bound.binding, plan: "requestsPage" });
      return (await f.engine.project({ selection: selected.selection })).rows[0]?.fields;
    };
    expect(await fields()).toMatchObject({ pending: 1, answered: 0 });
    const save = replica.save(
      [
        { id: requestKey("R"), kind: "planner/review-request", set: { "/title": "Local answer" } },
        { id: outcomeKey("R"), kind: "planner/review-outcome", set: { "/response/confirmed": true } },
      ],
      { conditional: true },
    );
    expect(await fields()).toMatchObject({ pending: 0, answered: 1 });
    replica.applyBatches([
      batch(
        2,
        "A",
        [{ id: requestKey("R"), kind: "planner/review-request", set: { "/title": "Remote title" } }],
        pos(1, 0),
      ),
      { seq: 3, device: "B", counter: 1, saves: [save] },
    ]);
    expect(await replica.outcome(save.id)).toMatchObject({ status: "refused" });
    expect(await fields()).toMatchObject({ pending: 1, answered: 0 });
    replica.applyBatches([
      batch(4, "A", [{ id: outcomeKey("R"), kind: "planner/review-outcome", del: true }], pos(3, 0)),
    ]);
    expect(await fields()).toMatchObject({ pending: 1, outcomeExists: 0 });
    replica.adopt({
      buckets: Array.from({ length: BUCKETS }, (_, bucket) => bucket),
      records: [replica.store.get(requestKey("R"))!],
      upToSeq: 4,
      upToPos: pos(4, 0),
      epoch: 2,
      manifest: "ordinary-adoption",
      pages: {},
      devices: { A: 4, B: 1 },
    });
    expect(await fields()).toMatchObject({ pending: 1, outcomeExists: 0 });
    replica.adopt({
      buckets: Array.from({ length: BUCKETS }, (_, bucket) => bucket),
      records: [],
      upToSeq: 0,
      upToPos: 0,
      epoch: 3,
      manifest: "ordinary-refound",
      refound: true,
      pages: {},
      devices: {},
    });
    expect(await fields()).toBeUndefined();
  } finally {
    await f.close();
  }
});
