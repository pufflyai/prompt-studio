import { expect, test } from "bun:test";
import { BUCKETS } from "../store/types";
import { coreNativeFixture } from "./engine.fixture";

const canonicalPages = (fixture: Awaited<ReturnType<typeof coreNativeFixture>>) =>
  Array.from({ length: BUCKETS }, (_, bucket) => fixture.replica.pageRecords(bucket)).flat();

test("actual refound adoption keeps the original assigned native request immutable and out of the new queue", async () => {
  const f = await coreNativeFixture();
  try {
    f.replica.save([{ id: "generic", kind: f.binding.kind, set: { "/x": 1 } }]);
    const assigned = await f.assign();
    f.replica.online = false;
    f.replica.orderer = null;
    const original = structuredClone(f.store.pending().find((entry) => entry.save.id === f.ready.save.id));
    expect(original?.batch).toBe(assigned.counter);
    const records = canonicalPages(f);
    await f.replica.adopt({
      buckets: Array.from({ length: BUCKETS }, (_, bucket) => bucket),
      records,
      upToSeq: 0,
      upToPos: 0,
      epoch: f.replica.meta().epoch + 1,
      manifest: "ordinary-refound-target",
      relayStateId: "ordinary-refound-target",
      pages: {},
      devices: {},
      refound: true,
    });
    await f.store.durable();
    expect(f.store.nativeRetainedPending(f.ready.save.id)).toEqual(original);
    expect(f.store.pending().some((entry) => entry.save.id === f.ready.save.id)).toBe(false);
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abc");
    expect(f.store.pending().find((entry) => entry.save.id !== f.ready.save.id)?.save.changes[0]?.id).toBe("generic");
    expect(f.store.outcome(f.ready.save.id)?.status).toBe("unconfirmed");
    f.replica.save([{ id: "after-adoption", kind: f.binding.kind, set: { "/x": 2 } }]);
    await f.store.durable();
    expect(f.store.get("after-adoption")?.val.x).toBe(2);
  } finally {
    await f.close();
  }
});

test("a summarized native delivery keeps file-owned recovery without copying its body into SQL outcomes", async () => {
  const f = await coreNativeFixture();
  try {
    const assigned = await f.assign();
    f.replica.online = false;
    f.replica.orderer = null;
    const before = f.replica.meta();
    f.replica.applyBatches([
      {
        seq: before.appliedSeq + 1,
        counter: 1,
        device: "other-device",
        saves: [
          {
            id: "other-device:delete",
            device: "other-device",
            base: before.appliedPos,
            at: Date.now(),
            changes: [{ id: f.binding.itemId, kind: f.binding.kind, del: true }],
          },
        ],
      },
    ]);
    await f.store.durable();
    const meta = f.replica.meta();
    await f.replica.adopt({
      buckets: Array.from({ length: BUCKETS }, (_, bucket) => bucket),
      records: canonicalPages(f),
      upToSeq: meta.appliedSeq + 1,
      upToPos: meta.appliedPos + 1,
      epoch: meta.epoch,
      manifest: "ordinary-compacted-state",
      relayStateId: "ordinary-compacted-state",
      pages: {},
      devices: { ...meta.devices, [f.replica.device]: assigned.counter },
    });
    await f.store.durable();
    expect(f.store.pending().some((entry) => entry.save.id === f.ready.save.id)).toBe(false);
    const outcome = f.store.outcome(f.ready.save.id);
    expect(outcome?.status).toBe("unconfirmed");
    expect(outcome?.detail).toEqual({ status: "unconfirmed" });
    expect(await f.replica.outcome(f.ready.save.id)).toBeUndefined();
    expect(f.store.get(f.binding.itemId)?.deleted).toBe(true);
  } finally {
    await f.close();
  }
});
