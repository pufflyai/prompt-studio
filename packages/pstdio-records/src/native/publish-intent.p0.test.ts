import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { RecordState } from "../core/types";
import { LocalOrderer, Replica } from "../engine/replica";
import { canonicalOf } from "../engine/state";
import { openStore } from "../store/store";
import { nativeHash } from "./binding";
import { coreNativeFixture } from "./engine.fixture";
import { NativeEvidenceFiles } from "./evidence-files";
import { nativeEvidenceKey } from "./evidence-types";
import { nativeInventory } from "./metadata";
import { observeNativePublication, prepareNativePublishIntents } from "./publish-intent";
import { captureNativeStoreReferences } from "./reachability";

const targetOf = (f: Awaited<ReturnType<typeof coreNativeFixture>>) => {
  const record = canonicalOf(f.store.get(f.binding.itemId))!;
  const reset: RecordState = {
    ...record,
    rev: 0,
    stamps: Object.fromEntries(Object.entries(record.stamps).map(([path, stamp]) => [path, [0, stamp[1]]])),
  };
  const manifest = { format: 2, epoch: 1, upToSeq: 0, upToPos: 0, pages: {}, devices: {} };
  return {
    stateId: "owned-reset-state",
    epoch: 1,
    manifest,
    manifestBytesHash: nativeHash(JSON.stringify(manifest)),
    records: (ids: readonly string[]) =>
      new Map(ids.map((id) => [id, id === record.id ? structuredClone(reset) : undefined])),
  };
};

test("pre-replace publication refs survive a lost result, stale local data and owner reopen", async () => {
  const f = await coreNativeFixture();
  let release: (() => void) | undefined;
  let reader: Database | undefined;
  let reopened: ReturnType<typeof openStore> | undefined;
  let files: NativeEvidenceFiles | undefined;
  try {
    const target = targetOf(f);
    const prepared = await prepareNativePublishIntents(f.store, f.files, target, new AbortController().signal);
    if (!prepared) throw new Error("Expected a real native publication intent");
    release = prepared.release;
    const intent = prepared.intents[0]!;
    expect(prepared.assertCurrent()).toBe(true);
    reader = new Database(f.store.path, { readonly: true });
    expect(
      reader
        .query<{ n: number }, []>(
          "SELECT count(*) AS n FROM staged WHERE json_extract(expected, '$.native.type') = 'native-publish-intent'",
        )
        .get()?.n,
    ).toBe(1);
    expect(JSON.stringify(intent)).not.toContain('"oldRecords"');
    expect(JSON.stringify(intent)).not.toContain('"abc"');
    const remoteEffects: string[] = [];
    const replace = async () => {
      remoteEffects.push(target.stateId);
      throw new Error("Replacement response was lost");
    };
    await expect(replace()).rejects.toThrow("response was lost");
    expect(remoteEffects).toEqual([target.stateId]);
    expect([...nativeInventory(f.store, "native-publish-intent")][0]?.phase).toBe("prepared");
    f.replica.orderer = new LocalOrderer();
    f.replica.save([{ id: "generic-progress", kind: f.binding.kind, set: { "/x": 1 } }]);
    await f.store.durable();
    expect(prepared.assertCurrent()).toBe(false);
    const won = observeNativePublication(f.store, intent, {
      phase: "reported-won",
      stateId: target.stateId,
      targetDigest: prepared.targetDigest,
    });
    await f.store.durable();
    expect(won.phase).toBe("reported-won");
    expect(
      observeNativePublication(f.store, intent, {
        phase: "not-won",
        stateId: target.stateId,
        targetDigest: prepared.targetDigest,
      }).phase,
    ).toBe("reported-won");
    await f.store.durable();
    release();
    release = undefined;
    reader.close();
    reader = undefined;
    await f.engine.close();
    await f.files.close();
    f.store.close();
    reopened = openStore({ path: f.store.path, schema: f.replica.schema });
    files = new NativeEvidenceFiles(f.root);
    const restored = [...nativeInventory(reopened, "native-publish-intent")][0]!;
    expect(restored.phase).toBe("reported-won");
    const roots = captureNativeStoreReferences(reopened);
    expect(roots.references.has(nativeEvidenceKey(restored.snapshot))).toBe(true);
    await files.reconcile({ field: f.binding, localAuthorityId: f.signer.ref.localAuthorityId }, async () => ({
      complete: true,
      references: roots.references,
    }));
    const lease = files.leaseSync(
      { field: f.binding, localAuthorityId: f.signer.ref.localAuthorityId },
      restored.snapshot,
    );
    try {
      const payload = JSON.parse(Buffer.from(lease.read()).toString("utf8")) as {
        previous: { epoch: number };
        target: { stateId: string };
        oldRecords: [string, RecordState][];
      };
      expect(payload.target.stateId).toBe(target.stateId);
      expect(payload.oldRecords.find(([id]) => id === f.binding.itemId)?.[1].val.body).toBe("abc");
    } finally {
      lease.release();
    }
  } finally {
    release?.();
    reader?.close();
    try {
      await files?.close();
    } finally {
      reopened?.close();
      await f.close();
    }
  }
});

test("failed publication metadata does not mutate records and its unreferenced files can retire", async () => {
  const f = await coreNativeFixture();
  try {
    f.store.idx.db.exec(
      "CREATE TEMP TRIGGER reject_native_publish BEFORE INSERT ON staged WHEN json_extract(NEW.expected, '$.native.type') = 'native-publish-intent' BEGIN SELECT RAISE(ABORT, 'publication write failed'); END",
    );
    await expect(
      prepareNativePublishIntents(f.store, f.files, targetOf(f), new AbortController().signal),
    ).rejects.toThrow("publication write failed");
    expect([...nativeInventory(f.store, "native-publish-intent")]).toHaveLength(0);
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcA");
    const roots = captureNativeStoreReferences(f.store);
    const cleaned = await f.files.reconcile(
      { field: f.binding, localAuthorityId: f.signer.ref.localAuthorityId },
      async () => ({ complete: true, references: roots.references }),
    );
    expect(cleaned.removed).toBeGreaterThan(0);
    f.store.idx.db.exec("DROP TRIGGER reject_native_publish");
    f.replica.save([{ id: "after-failure", kind: f.binding.kind, set: { "/x": 1 } }]);
    await f.store.durable();
    expect(f.store.get("after-failure")?.val.x).toBe(1);
  } finally {
    await f.close();
  }
});

test("a replica without native state does no target or file preparation", async () => {
  const store = openStore({ path: ":memory:", schema: { "example/item": {} } });
  const replica = new Replica({ store, device: "generic", schema: store.schema });
  const files = new NativeEvidenceFiles("unused", {
    publish: async () => {
      throw new Error("Unexpected native file preparation");
    },
    read: () => {
      throw new Error("Unexpected native file read");
    },
    entries: async () => [],
    remove: async () => {},
  });
  try {
    replica.save([{ id: "generic", kind: "example/item", set: { "/x": 1 } }]);
    const result = await prepareNativePublishIntents(
      store,
      files,
      {
        stateId: "generic-target",
        epoch: 1,
        manifest: {},
        manifestBytesHash: nativeHash("manifest"),
        records: () => {
          throw new Error("Unexpected target-data materialization");
        },
      },
      new AbortController().signal,
    );
    expect(result).toBeUndefined();
    expect(replica.pendingCount()).toBe(1);
    expect(store.get("generic")?.val.x).toBe(1);
  } finally {
    await files.close();
    store.close();
  }
});
