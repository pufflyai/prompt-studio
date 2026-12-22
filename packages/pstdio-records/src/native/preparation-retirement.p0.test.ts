import { expect, test } from "bun:test";
import { canonicalOf } from "../engine/state";
import { BUCKETS } from "../store/types";
import { nativeHash } from "./binding";
import { coreNativeFixture } from "./engine.fixture";
import { NativeOwnerClosedError } from "./operations";
import { prepareNativePublishIntents } from "./publish-intent";
import { prepareNativeTransition } from "./transition-preparation";

test.each([
  "publication",
  "transition",
] as const)("released %s preparation cannot validate a later operation after its evidence pins retire", async (kind) => {
  const f = await coreNativeFixture();
  let release: (() => void) | undefined;
  try {
    const before = f.store.pending();
    const signal = new AbortController().signal;
    let assertCurrent: () => unknown;
    if (kind === "publication") {
      const manifest = { epoch: 1 };
      const prepared = await prepareNativePublishIntents(
        f.store,
        f.files,
        {
          stateId: "ordinary-publication-state",
          epoch: 1,
          manifest,
          manifestBytesHash: nativeHash(JSON.stringify(manifest)),
          records: (ids) => new Map(ids.map((id) => [id, canonicalOf(f.store.get(id))])),
        },
        signal,
      );
      if (!prepared) throw new Error("Expected the ordinary native publication preparation");
      release = prepared.release;
      assertCurrent = prepared.assertCurrent;
    } else {
      const prepared = await prepareNativeTransition(
        f.store,
        f.files,
        {
          buckets: Array.from({ length: BUCKETS }, (_, bucket) => bucket),
          records: Array.from({ length: BUCKETS }, (_, bucket) => f.replica.pageRecords(bucket)).flat(),
          upToSeq: 0,
          upToPos: 0,
          epoch: 1,
          manifest: "ordinary-transition-state",
          pages: {},
          devices: {},
          refound: true,
        },
        signal,
      );
      if (!prepared) throw new Error("Expected the ordinary native transition preparation");
      release = prepared.release;
      assertCurrent = () => prepared.current(f.store);
    }
    expect(assertCurrent()).toBe(true);
    release();
    expect(assertCurrent).toThrow(NativeOwnerClosedError);
    expect(f.store.pending()).toEqual(before);
  } finally {
    release?.();
    await f.close();
  }
});
