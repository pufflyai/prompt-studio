import { expect, test } from "bun:test";
import { NativeEngine, NativeEvidenceFiles, openStore, Replica, type Save } from "pstdio-records";
import { nativeEngineFixture, nativeFrame } from "./engine.fixture";
import { issuerScope } from "./issuer.fixture";

test("an assigned native and generic batch reopens, resends and settles without signer hydration", async () => {
  const f = await nativeEngineFixture();
  let reopened: ReturnType<typeof openStore> | undefined;
  let files: NativeEvidenceFiles | undefined;
  let engine: NativeEngine | undefined;
  try {
    const opened = await f.openNative("restart-writer");
    const first = await f.engine.submit({
      context: opened.context,
      update: nativeFrame(opened.state, opened.context.writer.clientID, (text) => text.insert(3, "A")),
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
    });
    expect(first.kind).toBe("ready");
    f.replica.save([{ id: "generic-in-mixed-batch", kind: f.binding.kind, set: { "/title": "generic" } }]);
    const assigned = await f.assign();
    const assignedBody = JSON.stringify(assigned);
    expect(assigned.saves).toHaveLength(2);
    f.replica.online = false;
    f.replica.orderer = null;
    await f.engine.close();
    await f.files.close();
    f.signer.release();
    f.store.close();
    let protectedReads = 0;
    const get = f.provider.get;
    f.provider.get = async () => {
      protectedReads++;
      throw new Error("This transmission has no protected signer");
    };
    reopened = openStore({ path: f.store.path, schema: f.replica.schema });
    files = new NativeEvidenceFiles(f.root);
    const replica = new Replica({
      store: reopened,
      device: f.replica.device,
      schema: f.replica.schema,
      nativeEvidence: files,
    });
    const pushed = Promise.withResolvers<{ counter: number; saves: Save[] }>();
    replica.orderer = { push: (counter, saves) => pushed.resolve({ counter, saves: structuredClone(saves) }) };
    replica.online = true;
    replica.resend(0);
    const replay = await pushed.promise;
    expect(JSON.stringify(replay)).toBe(assignedBody);
    replica.applyBatches([
      { seq: replica.meta().appliedSeq + 1, device: replica.device, counter: replay.counter, saves: replay.saves },
    ]);
    await reopened.durable();
    expect(replica.pendingCount()).toBe(0);
    expect((await replica.outcome(replay.saves[0].id))?.status).toBe("synced");
    expect(reopened.get(f.binding.itemId)?.val.body).toBe("abcA");
    expect(reopened.get("generic-in-mixed-batch")?.val.title).toBe("generic");
    expect(protectedReads).toBe(0);
    f.provider.get = get;
    const signer = await f.open().prepareExisting(issuerScope, f.signer.ref);
    replica.online = false;
    replica.orderer = null;
    engine = new NativeEngine({ replica, files, finalize: f.finalize });
    const resumed = await engine.submit({
      context: opened.context,
      update: nativeFrame(replica.textState(f.binding.itemId, "/body")!, opened.context.writer.clientID, (text) =>
        text.insert(4, "B"),
      ),
      signer,
      admission: f.admission,
      memberSequence: 2,
    });
    expect(resumed.kind).toBe("ready");
    expect(reopened.get(f.binding.itemId)?.val.body).toBe("abcAB");
    signer.release();
  } finally {
    try {
      await engine?.close();
      await files?.close();
    } finally {
      reopened?.close();
      await f.close();
    }
  }
});
