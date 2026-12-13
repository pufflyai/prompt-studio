import { expect, test } from "bun:test";
import { planJoin } from "../engine/adoption";
import { Replica } from "../engine/replica";
import { openStore } from "../store/store";
import { coreNativeFixture } from "./engine.fixture";
import { readNative } from "./metadata";
import { NativeResources } from "./resources";
import { planReleaseNativePendingBody, planRetainNativePending } from "./retention";

test("a genuine join retains original assigned bytes outside ordinary visibility and generic queue replacement", async () => {
  const f = await coreNativeFixture();
  let reopened: ReturnType<typeof openStore> | undefined;
  try {
    f.replica.save([{ id: "generic", kind: f.binding.kind, set: { "/x": 1 } }]);
    const assigned = await f.assign();
    const original = JSON.stringify(f.store.pending().find((entry) => entry.save.id === f.ready.save.id));
    f.replica.online = false;
    f.replica.orderer = null;
    f.store.plan("reset", (read) => {
      const retention = planRetainNativePending(read, {
        reason: "join",
        epoch: 1,
        manifest: "target",
        headSequence: 1,
      });
      const joined = planJoin(read, f.replica.device, retention.remaining);
      return { batch: { ...joined, ...retention.batch }, value: undefined };
    });
    await f.store.durable();
    expect(JSON.stringify(f.store.nativeRetainedPending(f.ready.save.id))).toBe(original);
    expect(f.store.nativeRetainedPending(f.ready.save.id)?.batch).toBe(assigned.counter);
    expect(f.store.pending().some((entry) => entry.save.id === f.ready.save.id)).toBe(false);
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abc");
    const replica = new Replica({
      store: f.store,
      device: f.replica.device,
      schema: f.replica.schema,
      foldThreshold: 1,
    });
    replica.save([{ id: "new-generic", kind: f.binding.kind, set: { "/x": 2 } }]);
    await f.store.durable();
    expect(JSON.stringify(f.store.nativeRetainedPending(f.ready.save.id))).toBe(original);
    expect(() => f.store.commit({ pendingRemove: [f.ready.save.id] })).toThrow("durable file backing");
    expect(f.store.nativeRetainedPending(f.ready.save.id)).toBeDefined();
    f.store.close();
    reopened = openStore({ path: f.store.path, schema: f.replica.schema });
    expect(JSON.stringify(reopened.nativeRetainedPending(f.ready.save.id))).toBe(original);
    expect(reopened.pending().some((entry) => entry.save.id === f.ready.save.id)).toBe(false);
  } finally {
    reopened?.close();
    await f.close();
  }
});

test("file-backed original retirement keeps its structural identity reserved without a public outcome", async () => {
  const f = await coreNativeFixture();
  const resources = new NativeResources(
    f.files,
    f.binding,
    f.signer.ref.localAuthorityId,
    new AbortController().signal,
  );
  try {
    f.store.plan("reset", (read) => {
      const retention = planRetainNativePending(read, {
        reason: "join",
        epoch: 1,
        manifest: "target",
        headSequence: 1,
      });
      return {
        batch: { ...planJoin(read, f.replica.device, retention.remaining), ...retention.batch },
        value: undefined,
      };
    });
    await f.store.durable();
    f.store.plan("commit", (read) => ({
      batch: planReleaseNativePendingBody(read, f.ready.save.id, resources) ?? {},
      value: undefined,
    }));
    await f.store.durable();
    expect(f.store.nativeRetainedPending(f.ready.save.id)).toBeUndefined();
    f.store.idx.db.query("DELETE FROM outcomes WHERE save = ?").run(f.ready.save.id);
    expect(f.store.outcome(f.ready.save.id)).toBeUndefined();
    const replica = new Replica({ store: f.store, device: f.replica.device, schema: f.replica.schema });
    expect(() =>
      replica.save([{ id: "different-request", kind: f.binding.kind, set: { "/x": 1 } }], { id: f.ready.save.id }),
    ).toThrow("operation_id_reused");
    expect(readNative(f.store, "native-carrier", f.ready.save.id, f.ready.save.id)?.phase).toBe("retained");
    const retry = await f.engine.submit({
      context: f.opened.context,
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
      update: f.update,
    });
    expect(retry.kind).toBe("unknown");
  } finally {
    resources.release();
    await f.close();
  }
});

test("a same-stream evidence outage cannot hide an assigned native and generic batch", async () => {
  const f = await coreNativeFixture();
  try {
    f.replica.save([{ id: "generic", kind: f.binding.kind, set: { "/x": 1 } }]);
    const assigned = await f.assign();
    const before = JSON.stringify(f.store.pending());
    expect(() =>
      f.store.plan("commit", (read) => ({
        batch: planRetainNativePending(read, {
          reason: "refound",
          epoch: read.meta().epoch,
          manifest: "same-stream",
          headSequence: 1,
        }).batch,
        value: undefined,
      })),
    ).toThrow("genuine stream transition");
    expect(JSON.stringify(f.store.pending())).toBe(before);
    expect(assigned.saves).toHaveLength(2);
  } finally {
    await f.close();
  }
});
