import { expect, test } from "bun:test";
import { LocalOrderer } from "pstdio-records";
import { nativeEngineFixture, nativeFrame } from "./engine.fixture";

test("a conditional native group durably retains complete item witnesses without copying them into SQL", async () => {
  const f = await nativeEngineFixture();
  let release: (() => void) | undefined;
  try {
    f.replica.orderer = new LocalOrderer();
    f.replica.save([{ id: "other-item", kind: f.binding.kind, set: { "/flag": false } }]);
    await f.store.durable();
    f.replica.orderer = null;
    const opened = await f.openNative("conditional-whole-group");
    const ready = await f.engine.submit({
      context: opened.context,
      update: nativeFrame(opened.state, opened.context.writer.clientID, (text) => text.insert(3, "A")),
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
      conditional: true,
      changes: [
        { id: f.binding.itemId, kind: f.binding.kind, set: { "/title": "local" } },
        { id: "other-item", kind: f.binding.kind, set: { "/flag": true } },
      ],
    });
    expect(ready.kind).toBe("ready");
    if (ready.kind !== "ready") throw new Error("Expected a real conditional native carrier");
    const carrier = f.store.staged(
      JSON.stringify(["records-internal", "native-carrier", ready.save.id]),
      ready.save.id,
    )?.native;
    if (carrier?.type !== "native-carrier" || !carrier.condition) throw new Error("Missing native condition file");
    expect(carrier.condition.file.kind).toBe("condition-witness");
    const lease = f.files.leaseSync(
      { field: f.binding, localAuthorityId: f.signer.ref.localAuthorityId },
      carrier.condition.file,
    );
    release = lease.release;
    const encoded = Buffer.from(lease.read()).toString("utf8");
    const witness = JSON.parse(encoded) as {
      bodyHash: string;
      records: { id: string; stamps: Record<string, unknown> }[];
    };
    expect(witness.bodyHash).toBe(carrier.body.saveHash);
    expect(witness.records.map((record) => record.id).sort()).toEqual([f.binding.itemId, "other-item"].sort());
    expect(witness.records.find((record) => record.id === "other-item")?.stamps["/flag"]).toBeDefined();
    expect(JSON.stringify(carrier)).not.toContain('"stamps"');
    const meta = f.replica.meta();
    f.replica.applyBatches([
      {
        seq: meta.appliedSeq + 1,
        device: "remote",
        counter: 1,
        saves: [
          {
            id: "remote-fields",
            device: "remote",
            base: meta.appliedPos,
            at: 1,
            changes: [
              { id: f.binding.itemId, kind: f.binding.kind, set: { "/title": "remote" } },
              { id: "other-item", kind: f.binding.kind, set: { "/flag": "remote" } },
            ],
          },
        ],
      },
    ]);
    const assigned = await f.assign();
    f.replica.applyBatches([
      {
        seq: f.replica.meta().appliedSeq + 1,
        device: f.replica.device,
        counter: assigned.counter,
        saves: assigned.saves,
      },
    ]);
    expect((await f.replica.outcome(ready.save.id))?.status).toBe("refused");
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abc");
    expect(f.store.get("other-item")?.val.flag).toBe("remote");
    f.store.reset({});
    await f.store.durable();
    expect(Buffer.from(lease.read()).toString("utf8")).toBe(encoded);
    expect(f.store.scanAll().next().done).toBe(true);
  } finally {
    release?.();
    await f.close();
  }
});
