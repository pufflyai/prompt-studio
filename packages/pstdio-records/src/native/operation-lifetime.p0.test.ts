import { expect, test } from "bun:test";
import { LocalObservations } from "../core/local-observations";
import { NativeEngine } from "./engine";
import { coreNativeFixture } from "./engine.fixture";
import { encodeNativeState, withNativeDocument } from "./graph";
import { nativeRows } from "./metadata";

test("Native close joins admitted physical file preparation and withholds its reply", async () => {
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let armed = false;
  const f = await coreNativeFixture((io) => ({
    ...io,
    async publish(...args) {
      if (armed) {
        armed = false;
        entered.resolve();
        await release.promise;
      }
      await io.publish(...args);
    },
  }));
  try {
    const update = withNativeDocument(f.replica.textState(f.binding.itemId, "/body"), (document) => {
      document.clientID = f.opened.context.writer.clientID;
      document.getText("t").insert(4, "B");
      return encodeNativeState(document);
    });
    armed = true;
    const reply = f.engine.submit({
      context: f.opened.context,
      signer: f.signer,
      admission: f.admission,
      memberSequence: 2,
      update,
    });
    const observed = reply.then(
      (value) => ({ value, error: undefined }),
      (error: unknown) => ({ value: undefined, error }),
    );
    await entered.promise;
    let closed = false;
    const closing = f.engine.close().then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    release.resolve();
    const result = await observed;
    expect(result.error).toBeDefined();
    await closing;
    expect(
      [...nativeRows(f.store, "native-intent", f.opened.context.lineageId)].some((row) => row.sequence === 2),
    ).toBe(false);
  } finally {
    release.resolve();
    await f.close();
  }
});

test("an entered host failure drains actual durability before Native close releases its operation", async () => {
  const f = await coreNativeFixture();
  const durable = f.store.durable.bind(f.store);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const reason = new Error("Ordinary host finalization failed after recording its mutation");
  const local = new LocalObservations();
  let armed = false;
  let held = false;
  const engine = new NativeEngine({
    replica: f.replica,
    files: f.files,
    finalize: async (request, mutate) => {
      const before = new Map(request.recordIds.map((id) => [id, f.store.get(id)]));
      const mutation = mutate(f.guard);
      local.record([...mutation.visibleChanges], before, (id) => f.store.get(id));
      armed = true;
      throw reason;
    },
  });
  f.store.durable = async () => {
    const shouldHold = armed && !held;
    if (shouldHold) held = true;
    await durable();
    if (!shouldHold) return;
    entered.resolve();
    await release.promise;
  };
  try {
    const update = withNativeDocument(f.replica.textState(f.binding.itemId, "/body"), (document) => {
      document.clientID = f.opened.context.writer.clientID;
      document.getText("t").insert(4, "B");
      return encodeNativeState(document);
    });
    const observed = engine
      .submit({ context: f.opened.context, signer: f.signer, admission: f.admission, memberSequence: 2, update })
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(await Promise.race([entered.promise.then(() => "durability"), observed.then(() => "reply")])).toBe(
      "durability",
    );
    let closed = false;
    const closing = engine.close().then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    release.resolve();
    expect(await observed).toBe(reason);
    await closing;
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcAB");
  } finally {
    release.resolve();
    f.store.durable = durable;
    await engine.close();
    await f.close();
  }
});

test("post-write signer withdrawal withholds the reply after the host journals actual visible changes", async () => {
  const f = await coreNativeFixture();
  const controller = new AbortController();
  const reason = new Error("Actual prepared signer lease retired after the content mutation");
  const admission = { signal: controller.signal, assertCurrent: () => controller.signal.throwIfAborted() };
  const local = new LocalObservations();
  const mark = local.snapshot();
  const signer = {
    ...f.signer,
    assertActive() {
      f.signer.assertActive();
      if (f.store.get(f.binding.itemId)?.val.body === "abcAB") controller.abort(reason);
      controller.signal.throwIfAborted();
    },
  };
  const engine = new NativeEngine({
    replica: f.replica,
    files: f.files,
    finalize: async (request, mutate) => {
      const before = new Map(request.recordIds.map((id) => [id, f.store.get(id)]));
      const mutation = mutate(f.guard);
      local.record([...mutation.visibleChanges], before, (id) => f.store.get(id));
      return mutation;
    },
  });
  try {
    const update = withNativeDocument(f.replica.textState(f.binding.itemId, "/body"), (document) => {
      document.clientID = f.opened.context.writer.clientID;
      document.getText("t").insert(4, "B");
      return encodeNativeState(document);
    });
    const error = await engine.submit({ context: f.opened.context, signer, admission, memberSequence: 2, update }).then(
      () => undefined,
      (error: unknown) => error,
    );
    expect(error).toBe(reason);
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcAB");
    expect(local.conflicts(mark, [{ id: f.binding.itemId, kind: f.binding.kind, text: { "/body": update } }])).toEqual([
      { id: f.binding.itemId, path: "/body" },
    ]);
  } finally {
    await engine.close();
    await f.close();
  }
});

test("source withdrawal while actual durability is held joins close and preserves the committed content", async () => {
  const f = await coreNativeFixture();
  const durable = f.store.durable.bind(f.store);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const controller = new AbortController();
  const admission = { signal: controller.signal, assertCurrent: () => controller.signal.throwIfAborted() };
  let armed = false;
  let held = false;
  const engine = new NativeEngine({
    replica: f.replica,
    files: f.files,
    finalize: async (request, mutate) => {
      const result = await f.finalize(request, mutate);
      armed = true;
      return result;
    },
  });
  f.store.durable = async () => {
    const shouldHold = armed && !held;
    if (shouldHold) held = true;
    await durable();
    if (!shouldHold) return;
    entered.resolve();
    await release.promise;
  };
  try {
    const update = withNativeDocument(f.replica.textState(f.binding.itemId, "/body"), (document) => {
      document.clientID = f.opened.context.writer.clientID;
      document.getText("t").insert(4, "B");
      return encodeNativeState(document);
    });
    const observed = engine
      .submit({ context: f.opened.context, signer: f.signer, admission, memberSequence: 2, update })
      .then(
        (value) => ({ value, error: undefined }),
        (error: unknown) => ({ value: undefined, error }),
      );
    await entered.promise;
    const reason = new Error("Actual source lease closed");
    controller.abort(reason);
    let closed = false;
    const closing = engine.close().then(() => {
      closed = true;
    });
    await Promise.resolve();
    expect(closed).toBe(false);
    release.resolve();
    expect((await observed).error).toBe(reason);
    await closing;
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcAB");
    expect(
      [...nativeRows(f.store, "native-intent", f.opened.context.lineageId)].find((row) => row.sequence === 2)
        ?.disposition,
    ).toBe("ready");
  } finally {
    release.resolve();
    f.store.durable = durable;
    await engine.close();
    await f.close();
  }
});

test("the owning guard validates the actual mixed completion atomically and replay remains a read", async () => {
  const f = await coreNativeFixture();
  let engine: NativeEngine | undefined;
  try {
    const checked: string[][] = [];
    engine = new NativeEngine({
      replica: f.replica,
      files: f.files,
      finalize: async (request, mutate) => {
        expect(request.binding).toEqual(f.binding);
        return mutate({
          assertCurrent: f.admission.assertCurrent,
          validateChanges(changes) {
            checked.push(changes.map(({ id }) => id));
            throw new Error("Ordinary captured write grant was withdrawn");
          },
        });
      },
    });
    expect(
      (
        await engine.submit({
          context: f.opened.context,
          signer: f.signer,
          admission: f.admission,
          memberSequence: 1,
          update: f.update,
        })
      ).kind,
    ).toBe("ready");
    expect(checked).toEqual([]);
    const assigned = await f.assign();
    f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...assigned }]);
    f.replica.orderer = null;
    await f.store.durable();
    const before = f.store.pending();
    const intents = [...nativeRows(f.store, "native-intent", f.opened.context.lineageId)];
    const update = withNativeDocument(f.replica.textState(f.binding.itemId, "/body"), (document) => {
      document.clientID = f.opened.context.writer.clientID;
      document.getText("t").insert(4, "B");
      return encodeNativeState(document);
    });
    await expect(
      engine.submit({
        context: f.opened.context,
        signer: f.signer,
        admission: f.admission,
        memberSequence: 2,
        update,
        changes: [{ id: "mixed", kind: f.binding.kind, set: { "/flag": true } }],
      }),
    ).rejects.toThrow("write grant");
    expect(checked[0]).toContain("mixed");
    expect(checked[0]).toContain(f.binding.itemId);
    expect(f.store.pending()).toEqual(before);
    expect([...nativeRows(f.store, "native-intent", f.opened.context.lineageId)]).toEqual(intents);
    expect(f.store.get("mixed")).toBeUndefined();
  } finally {
    await engine?.close();
    await f.close();
  }
});
