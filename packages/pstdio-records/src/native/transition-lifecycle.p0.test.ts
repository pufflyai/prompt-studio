import { expect, test } from "bun:test";
import * as Y from "yjs";
import { mergeText, textEdit } from "../core/text";
import { BUCKETS } from "../store/types";
import { coreNativeFixture } from "./engine.fixture";
import { nativeFieldAddress, nativeInventory, readNative } from "./metadata";
import { captureNativeStoreReferences } from "./reachability";
import { readNativeGraph } from "./resources";

const targetOf = (f: Awaited<ReturnType<typeof coreNativeFixture>>) => ({
  buckets: Array.from({ length: BUCKETS }, (_, bucket) => bucket),
  records: Array.from({ length: BUCKETS }, (_, bucket) => f.replica.pageRecords(bucket)).flat(),
  upToSeq: 0,
  upToPos: 0,
  epoch: f.replica.meta().epoch + 1,
  manifest: "ordinary-transition-state",
  relayStateId: "ordinary-transition-state",
  pages: {},
  devices: {},
  refound: true,
});

test("an actual native join retains its assigned conditional body and file-owned accepted witnesses", async () => {
  const f = await coreNativeFixture();
  try {
    const accepted = await f.assign();
    f.replica.online = false;
    f.replica.orderer = null;
    f.replica.applyBatches([
      {
        seq: f.replica.meta().appliedSeq + 1,
        counter: accepted.counter,
        device: f.replica.device,
        saves: accepted.saves,
      },
    ]);
    await f.store.durable();
    const document = new Y.Doc({ gc: false });
    let update: string;
    try {
      Y.applyUpdate(document, Buffer.from(mergeText([f.opened.state, f.update]).state, "base64"));
      document.clientID = f.opened.context.writer.clientID;
      const before = Y.encodeStateVector(document);
      document.getText("t").insert(4, "B");
      update = Buffer.from(Y.encodeStateAsUpdate(document, before)).toString("base64");
    } finally {
      document.destroy();
    }
    const conditional = await f.engine.submit({
      context: f.opened.context,
      signer: f.signer,
      admission: f.admission,
      memberSequence: 2,
      conditional: true,
      changes: [{ id: f.binding.itemId, kind: f.binding.kind, set: { "/title": "guarded" } }],
      update,
    });
    if (conditional.kind !== "ready") throw new Error("Expected the ordinary conditional intent");
    await f.assign();
    f.replica.online = false;
    f.replica.orderer = null;
    const original = f.store.pending();
    const waiting = f.replica.outcome(original[0]!.save.id);
    await f.replica.prepareJoin({ epoch: 1, manifest: "observed-nonempty-state", headSequence: 1 });
    expect(await waiting).toBeUndefined();
    for (const entry of original) expect(f.store.nativeRetainedPending(entry.save.id)).toEqual(entry);
    expect(f.store.pending().every((entry) => !original.some((old) => old.save.id === entry.save.id))).toBe(true);
    const transition = [...nativeInventory(f.store, "native-transition")][0]!;
    expect(transition.witness.purpose).toBe("join-intent");
    expect(transition.witness.conditions.length).toBeGreaterThan(0);
    expect(
      mergeText([readNativeGraph(f.files, f.binding, f.signer.ref.localAuthorityId, transition.oldAccepted)]).text,
    ).toBe("abcA");
    expect(
      captureNativeStoreReferences(f.store).references.has(
        `${transition.witness.snapshot.scope}:${transition.witness.snapshot.sha256}`,
      ),
    ).toBe(true);
    expect(
      readNative(f.store, "native-lineage", nativeFieldAddress(f.binding), f.opened.context.lineageId)?.transitions,
    ).toContain(transition.id);
  } finally {
    await f.close();
  }
});

test("cancelling native transition preparation drains its file work without clearing current intent or generic progress", async () => {
  let blocked = false;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const f = await coreNativeFixture((io) => ({
    ...io,
    async publish(ref, bytes, signal) {
      if (blocked && ref.kind === "transition-snapshot") {
        entered.resolve();
        const aborted = Promise.withResolvers<never>();
        const stop = () => aborted.reject(signal.reason);
        signal.addEventListener("abort", stop, { once: true });
        try {
          signal.throwIfAborted();
          await Promise.race([release.promise, aborted.promise]);
          signal.throwIfAborted();
        } finally {
          signal.removeEventListener("abort", stop);
        }
      }
      await io.publish(ref, bytes, signal);
    },
  }));
  let completed: Promise<unknown> | undefined;
  try {
    const original = structuredClone(f.store.pending());
    const before = f.replica.meta();
    blocked = true;
    const controller = new AbortController();
    const pending = f.replica.adopt(targetOf(f), controller.signal);
    completed = Promise.resolve(pending).then(
      () => ({ done: true }),
      (error) => ({ error }),
    );
    await Promise.race([
      entered.promise,
      completed.then(() => {
        throw new Error("Transition ended before its controlled file phase");
      }),
    ]);
    const generic = f.replica.save([{ id: "generic-during-preparation", kind: f.binding.kind, set: { "/x": 1 } }]);
    await f.store.durable();
    const cancelled = new Error("ordinary transition cancelled");
    controller.abort(cancelled);
    expect(await completed).toEqual({ error: cancelled });
    expect(f.store.pending().find((entry) => entry.save.id === original[0]!.save.id)).toEqual(original[0]);
    expect(
      f.store.pending().some((entry) => [entry.save.id, ...(entry.save.supersedes ?? [])].includes(generic.id)),
    ).toBe(true);
    expect(f.store.get("generic-during-preparation")?.val.x).toBe(1);
    expect([f.replica.meta().epoch, f.replica.meta().manifest]).toEqual([before.epoch, before.manifest]);
    expect([...nativeInventory(f.store, "native-transition")]).toHaveLength(0);
  } finally {
    release.resolve();
    try {
      await completed;
    } finally {
      await f.close();
    }
  }
});

test("a changed join read set retries without clearing the newly accepted canonical graph", async () => {
  let blocked = false;
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const f = await coreNativeFixture((io) => ({
    ...io,
    async publish(ref, bytes, signal) {
      if (blocked && ref.kind === "transition-snapshot") {
        blocked = false;
        entered.resolve();
        await release.promise;
      }
      await io.publish(ref, bytes, signal);
    },
  }));
  let ended: Promise<unknown> | undefined;
  try {
    blocked = true;
    const joining = f.replica.prepareJoin({ epoch: 1, manifest: "observed-next-state", headSequence: 1 });
    ended = Promise.resolve(joining).then(
      () => ({ done: true }),
      (error) => ({ error }),
    );
    await Promise.race([
      entered.promise,
      ended.then(() => {
        throw new Error("Join ended before controlled preparation");
      }),
    ]);
    const meta = f.replica.meta();
    f.replica.applyBatches([
      {
        seq: meta.appliedSeq + 1,
        counter: 1,
        device: "ordinary-remote-writer",
        saves: [
          {
            id: "ordinary-remote-writer:accepted-text",
            device: "ordinary-remote-writer",
            base: meta.appliedPos,
            at: 1,
            changes: [
              { id: f.binding.itemId, kind: f.binding.kind, text: { "/body": textEdit(f.opened.state, "abcR", 99) } },
            ],
          },
        ],
      },
    ]);
    await f.store.durable();
    release.resolve();
    expect(await ended).toEqual({ done: true });
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcR");
    const transition = [...nativeInventory(f.store, "native-transition")][0]!;
    expect(
      mergeText([readNativeGraph(f.files, f.binding, f.signer.ref.localAuthorityId, transition.oldAccepted)]).text,
    ).toBe("abcR");
  } finally {
    release.resolve();
    try {
      await ended;
    } finally {
      await f.close();
    }
  }
});
