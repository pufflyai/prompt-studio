import { expect, test } from "bun:test";
import { applyCanonical, BUCKETS, NativeEngine, NativeEvidenceUnavailable, Replica, textEdit } from "pstdio-records";
import { nativeEngineFixture, nativeFrame } from "./engine.fixture";

test.each([
  "declaration",
  "evidence",
] as const)("a retired original writer remains retired through temporary %s absence and retains its new draft", async (missing) => {
  let unavailable = false;
  const f = await nativeEngineFixture((io) => ({
    ...io,
    read(ref) {
      if (unavailable && ref.kind === "basis")
        throw new NativeEvidenceUnavailable(new Error("Owned basis is temporarily unavailable"));
      return io.read(ref);
    },
  }));
  try {
    const opened = await f.openNative("writer-that-will-be-refused");
    const first = {
      context: opened.context,
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
      conditional: true,
      changes: [{ id: f.binding.itemId, kind: f.binding.kind, set: { "/title": "conditional-title" } }],
      update: nativeFrame(opened.state, opened.context.writer.clientID, (text) => text.insert(3, "X")),
    };
    const ready = await f.engine.submit(first);
    if (ready.kind !== "ready") throw new Error("Expected the ordinary conditional frame to become ready");
    const before = f.replica.meta();
    f.replica.applyBatches([
      {
        seq: before.appliedSeq + 1,
        counter: 1,
        device: "ordinary-other-writer",
        saves: [
          {
            id: "ordinary-other-writer:title",
            device: "ordinary-other-writer",
            base: before.appliedPos,
            at: 1,
            changes: [{ id: f.binding.itemId, kind: f.binding.kind, set: { "/title": "accepted-title" } }],
          },
        ],
      },
    ]);
    const assigned = await f.assign();
    f.replica.online = false;
    f.replica.orderer = null;
    f.replica.applyBatches([
      {
        seq: f.replica.meta().appliedSeq + 1,
        counter: assigned.counter,
        device: f.replica.device,
        saves: assigned.saves,
      },
    ]);
    await f.store.durable();
    expect((await f.replica.outcome(ready.save.id))?.status).toBe("refused");
    expect((await f.engine.submit(first)).kind).toBe("retired");
    const prior = ready.save.changes.find((change) => change.id === f.binding.itemId)!.text![f.binding.path];
    const second = {
      context: opened.context,
      signer: f.signer,
      admission: f.admission,
      memberSequence: 2,
      update: nativeFrame(prior, opened.context.writer.clientID, (text) => text.insert(4, "Y")),
    };
    if (missing === "declaration") f.store.registerKinds({ [f.binding.kind]: {} });
    else unavailable = true;
    const retained = await f.engine.submit(second);
    expect(retained.kind).toBe("retired");
    expect(retained.kind === "retired" && retained.recovery.kind).toBe("raw-frame");
    unavailable = false;
    f.store.registerKinds({ [f.binding.kind]: { text: [f.binding.path] } });
    expect((await f.engine.submit(second)).kind).toBe("retired");
    expect(f.replica.pendingCount()).toBe(0);
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abc");
  } finally {
    await f.close();
  }
});

test("an admitted original writer retains its draft while a queued plain edit hides its field", async () => {
  const f = await nativeEngineFixture();
  try {
    const opened = await f.openNative("writer-before-schema-change");
    f.store.registerKinds({ [f.binding.kind]: {} });
    const ordinary = f.replica.save([{ id: f.binding.itemId, kind: f.binding.kind, unset: [f.binding.path] }], {
      conditional: true,
    });
    await f.store.durable();
    f.store.registerKinds({ [f.binding.kind]: { text: [f.binding.path] } });
    const update = nativeFrame(opened.state, opened.context.writer.clientID, (text) => text.insert(3, "X"));
    const input = { context: opened.context, update, signer: f.signer, admission: f.admission, memberSequence: 1 };
    const held = await f.engine.submit(input);
    expect(held.kind).toBe("held");
    expect(f.store.pending().map((entry) => entry.save.id)).toEqual([ordinary.id]);
    const draft = f.store.nativeMetadataPage("native-intent", opened.context.lineageId)[0];
    expect(draft?.type === "native-intent" && draft.disposition).toBe("held");
    expect(draft?.type === "native-intent" && draft.rawFrame.kind).toBe("raw-frame");
    const before = f.replica.meta();
    f.replica.applyBatches([
      {
        seq: before.appliedSeq + 1,
        counter: 1,
        device: "remote-writer",
        saves: [
          {
            id: "remote-writer:text",
            device: "remote-writer",
            base: before.appliedPos,
            at: 1,
            changes: [
              { id: f.binding.itemId, kind: f.binding.kind, text: { "/body": textEdit(opened.state, "abcR", 88) } },
            ],
          },
        ],
      },
    ]);
    const assigned = await f.assign();
    f.replica.online = false;
    f.replica.orderer = null;
    f.replica.applyBatches([
      {
        seq: f.replica.meta().appliedSeq + 1,
        counter: assigned.counter,
        device: f.replica.device,
        saves: assigned.saves,
      },
    ]);
    await f.store.durable();
    expect((await f.replica.outcome(ordinary.id))?.status).toBe("refused");
    const ready = await f.engine.submit(input);
    expect(ready.kind).toBe("ready");
    expect(f.store.get(f.binding.itemId)?.val.body).toContain("X");
    expect(f.store.get(f.binding.itemId)?.val.body).toContain("R");
  } finally {
    await f.close();
  }
});

test("a redeclared text source does not expose a graph hidden by its queued ordinary plain edit", async () => {
  const f = await nativeEngineFixture();
  try {
    f.store.registerKinds({ [f.binding.kind]: {} });
    const ordinary = f.replica.save([{ id: f.binding.itemId, kind: f.binding.kind, unset: [f.binding.path] }]);
    await f.store.durable();
    f.store.registerKinds({ [f.binding.kind]: { text: [f.binding.path] } });
    await expect(f.openNative("after-redeclare")).rejects.toThrow("visible");
    expect(f.store.get(f.binding.itemId)?.val.body).toBeUndefined();
    expect(f.store.pending().map((entry) => entry.save.id)).toEqual([ordinary.id]);
  } finally {
    await f.close();
  }
});

test.each([
  "adopt",
  "reset",
] as const)("genuine terminal source knowledge survives %s and fences a fresh local authority", async (transition) => {
  const f = await nativeEngineFixture();
  let other: NativeEngine | undefined;
  let signer: Awaited<ReturnType<ReturnType<typeof f.open>["prepareAbsent"]>> | undefined;
  try {
    await f.openNative("before-delete");
    const live = structuredClone(f.store.get(f.binding.itemId)!);
    const before = f.replica.meta();
    const save = {
      id: "other-device:delete",
      device: "other-device",
      base: before.appliedPos,
      at: Date.now(),
      changes: [{ id: f.binding.itemId, kind: f.binding.kind, del: true as const }],
    };
    if (transition === "adopt") {
      f.replica.applyBatches([{ seq: before.appliedSeq + 1, counter: 1, device: save.device, saves: [save] }]);
      await f.store.durable();
      await f.replica.adopt({
        buckets: Array.from({ length: BUCKETS }, (_, bucket) => bucket),
        records: [live],
        epoch: f.replica.meta().epoch + 1,
        upToSeq: 0,
        upToPos: 0,
        manifest: "ordinary-contradictory-target",
        relayStateId: "ordinary-contradictory-target",
        pages: {},
        devices: {},
        refound: true,
      });
    } else {
      // The supported low-level restore boundary must preserve a known tombstone too,
      // even when a real Core change was imported without the Replica observer.
      const deleted = applyCanonical(live, save.changes[0], save, before.appliedPos + 1).state!;
      f.store.commit({ puts: [deleted] });
      await f.store.durable();
      f.store.reset({ puts: [live] });
    }
    await f.store.durable();
    const owner = f.open();
    const device = "another-local-authority";
    signer = await owner.prepareAbsent({ field: f.binding, replicaId: device });
    const replica = new Replica({ store: f.store, device, schema: f.store.schema, nativeEvidence: f.files });
    other = new NativeEngine({ replica, files: f.files, finalize: f.finalize });
    await expect(
      other.open({
        binding: f.binding,
        signer,
        admission: f.admission,
        lineageId: "new-source-writer",
        draftUUID: crypto.randomUUID(),
        familyId: "new-local-family",
      }),
    ).rejects.toThrow("terminal");
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abc");
    replica.save([{ id: "independent", kind: f.binding.kind, set: { "/x": 1 } }]);
    await f.store.durable();
    expect(f.store.get("independent")?.val.x).toBe(1);
  } finally {
    try {
      await other?.close();
    } finally {
      signer?.release();
      await f.close();
    }
  }
});

test("an empty pending initializer is not canonical source readiness and its original frame can later proceed", async () => {
  const f = await nativeEngineFixture();
  let signer: Awaited<ReturnType<ReturnType<typeof f.open>["prepareAbsent"]>> | undefined;
  try {
    const binding = { ...f.binding, path: "/empty", lifetime: "empty-field-lifetime" };
    f.store.registerKinds({ [binding.kind]: { text: ["/body", "/empty"] } });
    const initialization = f.replica.save(
      [
        {
          id: binding.itemId,
          kind: binding.kind,
          set: { "/title": "initializing-empty-field" },
          text: { "/empty": textEdit(undefined, "", 33) },
        },
      ],
      { conditional: true },
    );
    await f.store.durable();
    const owner = f.open();
    signer = await owner.prepareAbsent({ field: binding, replicaId: f.replica.device });
    const opened = await f.engine.open({
      binding,
      signer,
      admission: f.admission,
      lineageId: "pending-empty-writer",
      familyId: "empty-field-family",
      draftUUID: crypto.randomUUID(),
    });
    await owner.markPublished(signer);
    const update = nativeFrame(opened.state, opened.context.writer.clientID, (text) => text.insert(0, "X"));
    const held = await f.engine.submit({
      context: opened.context,
      signer,
      admission: f.admission,
      memberSequence: 1,
      update,
    });
    expect(held.kind).toBe("held");
    expect(JSON.parse(opened.context.basis.body).accepted).toBe(false);
    expect(f.store.pending().map((entry) => entry.save.id)).toEqual([initialization.id]);
    expect(f.store.get(binding.itemId)?.val.empty).toBe("");
    const assigned = await f.assign();
    f.replica.online = false;
    f.replica.orderer = null;
    f.replica.applyBatches([
      {
        seq: f.replica.meta().appliedSeq + 1,
        counter: assigned.counter,
        device: f.replica.device,
        saves: assigned.saves,
      },
    ]);
    await f.store.durable();
    const ready = await f.engine.submit({
      context: opened.context,
      signer,
      admission: f.admission,
      memberSequence: 1,
      update,
    });
    expect(ready.kind).toBe("ready");
    expect(f.store.get(binding.itemId)?.val.empty).toBe("X");
    expect(f.replica.pendingCount()).toBe(1);
  } finally {
    signer?.release();
    await f.close();
  }
});
