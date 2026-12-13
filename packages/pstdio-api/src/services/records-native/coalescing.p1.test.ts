import { expect, test } from "bun:test";
import { textEdit } from "pstdio-records";
import { nativeEngineFixture, nativeFrame } from "./engine.fixture";

test("compatible never-assigned native frames retain every represented lineage in one carrier", async () => {
  const f = await nativeEngineFixture();
  try {
    const first = await f.openNative("writer-A");
    const a = await f.engine.submit({
      context: first.context,
      update: nativeFrame(first.state, first.context.writer.clientID, (text) => text.insert(3, "A")),
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
    });
    expect(a.kind).toBe("ready");
    const second = await f.openNative("writer-B");
    const b = await f.engine.submit({
      context: second.context,
      update: nativeFrame(second.state, second.context.writer.clientID, (text) => text.insert(4, "B")),
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
    });
    expect(b.kind).toBe("ready");
    expect(f.replica.pendingCount()).toBe(1);
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcAB");
    if (a.kind !== "ready" || b.kind !== "ready") throw new Error("Expected ready native frames");
    expect(b.save.supersedes).toContain(a.save.id);
    const carrier = f.store.staged(
      JSON.stringify(["records-internal", "native-carrier", b.save.id]),
      b.save.id,
    )?.native;
    expect(carrier?.type === "native-carrier" && carrier.components.map((part) => part.lineageId).sort()).toEqual(
      [first.context.lineageId, second.context.lineageId].sort(),
    );
    const c = await f.engine.submit({
      context: second.context,
      update: nativeFrame(f.replica.textState(f.binding.itemId, "/body")!, second.context.writer.clientID, (text) =>
        text.insert(5, "C"),
      ),
      signer: f.signer,
      admission: f.admission,
      memberSequence: 2,
    });
    expect(c.kind).toBe("ready");
    expect(f.replica.pendingCount()).toBe(1);
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcABC");
    if (c.kind !== "ready") throw new Error("Expected a ready native continuation");
    expect(c.save.supersedes?.sort()).toEqual([a.save.id, b.save.id].sort());
    const assigned = await f.assign();
    expect(assigned.saves).toHaveLength(1);
    f.replica.applyBatches([
      {
        seq: f.replica.meta().appliedSeq + 1,
        device: f.replica.device,
        counter: assigned.counter,
        saves: assigned.saves,
      },
    ]);
    await f.store.durable();
    expect((await f.replica.outcome(a.save.id))?.status).toBe("synced");
    expect((await f.replica.outcome(b.save.id))?.status).toBe("synced");
    expect((await f.replica.outcome(c.save.id))?.status).toBe("synced");
    expect(f.replica.pendingCount()).toBe(0);
  } finally {
    await f.close();
  }
});

test("an unsafe newer completion leaves an older ready native carrier unchanged", async () => {
  const f = await nativeEngineFixture();
  try {
    const opened = await f.openNative("ready-before-generic");
    const a = await f.engine.submit({
      context: opened.context,
      update: nativeFrame(opened.state, opened.context.writer.clientID, (text) => text.insert(3, "A")),
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
    });
    expect(a.kind).toBe("ready");
    const before = JSON.stringify(f.store.pending()[0]);
    const draft = f.replica.textState(f.binding.itemId, "/body")!;
    f.replica.save([
      {
        id: f.binding.itemId,
        kind: f.binding.kind,
        text: { "/body": textEdit(f.replica.textState(f.binding.itemId, "/body"), "abcAN", 31) },
      },
    ]);
    const held = await f.engine.submit({
      context: opened.context,
      update: nativeFrame(draft, opened.context.writer.clientID, (text) => text.insert(4, "B")),
      signer: f.signer,
      admission: f.admission,
      memberSequence: 2,
    });
    expect(held.kind).toBe("held");
    expect(JSON.stringify(f.store.pending()[0])).toBe(before);
    expect(f.replica.pendingCount()).toBe(2);
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcAN");
  } finally {
    await f.close();
  }
});

test("assignment prevents native body coalescing while a later safe frame remains independently ready", async () => {
  const f = await nativeEngineFixture();
  try {
    const opened = await f.openNative("assigned-writer");
    const first = await f.engine.submit({
      context: opened.context,
      update: nativeFrame(opened.state, opened.context.writer.clientID, (text) => text.insert(3, "A")),
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
    });
    expect(first.kind).toBe("ready");
    const assigned = await f.assign();
    const before = JSON.stringify(assigned.saves);
    f.replica.applyBatches([
      {
        seq: f.replica.meta().appliedSeq + 1,
        device: f.replica.device,
        counter: assigned.counter,
        saves: assigned.saves,
      },
    ]);
    await f.store.durable();
    f.replica.online = false;
    f.replica.orderer = null;
    const next = await f.engine.submit({
      context: opened.context,
      update: nativeFrame(f.replica.textState(f.binding.itemId, "/body")!, opened.context.writer.clientID, (text) =>
        text.insert(4, "B"),
      ),
      signer: f.signer,
      admission: f.admission,
      memberSequence: 2,
    });
    expect(next.kind).toBe("ready");
    expect(JSON.stringify(assigned.saves)).toBe(before);
    expect(next.kind === "ready" && next.save.supersedes).toBeUndefined();
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcAB");
  } finally {
    await f.close();
  }
});
