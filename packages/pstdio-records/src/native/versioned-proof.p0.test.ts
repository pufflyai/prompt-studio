import { expect, test } from "bun:test";
import { join } from "node:path";
import { Replica } from "../engine/replica";
import { openStore, type Store } from "../store/store";
import { NativeEngine } from "./engine";
import { coreNativeFixture } from "./engine.fixture";
import { NativeEvidenceFiles } from "./evidence-files";

test("versioned native proof and receipt retain their identity through a same-owner Store reopen", async () => {
  const f = await coreNativeFixture();
  let reopened: Store | undefined;
  let files: NativeEvidenceFiles | undefined;
  let engine: NativeEngine | undefined;
  try {
    const basis = f.signer.verify(f.opened.context.basis);
    const family = f.signer.verify(f.opened.context.family);
    const receipt = f.signer.verify(f.ready.receipt);
    expect(basis.graph).toMatchObject({ normalization: "t-spans-v2" });
    expect(family.foundation).toMatchObject({ normalization: "t-spans-v2" });
    expect(receipt).toMatchObject({ normalization: "t-spans-v2" });
    const schema = structuredClone(f.store.schema);
    await f.engine.close();
    await f.files.close();
    f.store.close();
    reopened = openStore({ path: join(f.root, "records.db"), schema });
    files = new NativeEvidenceFiles(f.root);
    const replica = new Replica({ store: reopened, device: f.replica.device, schema, nativeEvidence: files });
    engine = new NativeEngine({ replica, files, finalize: f.finalize });
    const repeated = await engine.submit({
      context: f.opened.context,
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
      update: f.update,
    });
    expect(repeated).toEqual(f.ready);
    expect(reopened.pending().map((entry) => entry.save.id)).toEqual([f.ready.save.id]);
    expect(reopened.get(f.binding.itemId)?.val.body).toBe("abcA");
  } finally {
    try {
      await engine?.close();
    } finally {
      try {
        await files?.close();
      } finally {
        reopened?.close();
        await f.close();
      }
    }
  }
});
