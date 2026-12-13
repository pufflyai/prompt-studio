import { expect, test } from "bun:test";
import { textEdit } from "../core/text";
import { coreNativeFixture } from "./engine.fixture";
import { encodeNativeState, withNativeDocument } from "./graph";
import { NativeOwnerClosedError } from "./operations";
import { prepareNativeAuthor } from "./preparation";
import { NativeResources } from "./resources";

test("an ordinary source edit during native evidence preparation requires a fresh guarded read", async () => {
  let duringPublish: (() => void) | undefined;
  const f = await coreNativeFixture((io) => ({
    ...io,
    async publish(...args) {
      const edit = duringPublish;
      duringPublish = undefined;
      edit?.();
      await io.publish(...args);
    },
  }));
  const resources = new NativeResources(
    f.files,
    f.binding,
    f.signer.ref.localAuthorityId,
    new AbortController().signal,
  );
  try {
    const assigned = await f.assign();
    f.replica.applyBatches([
      {
        seq: f.replica.meta().appliedSeq + 1,
        device: f.replica.device,
        counter: assigned.counter,
        saves: assigned.saves,
      },
    ]);
    f.replica.orderer = null;
    await f.store.durable();
    const opened = await f.engine.open({
      binding: f.binding,
      signer: f.signer,
      admission: f.admission,
      lineageId: "prepared-source-reader",
      familyId: "prepared-source-family",
      draftUUID: crypto.randomUUID(),
    });
    const input = {
      context: opened.context,
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
      update: textEdit(opened.state, "abcAX", opened.context.writer.clientID),
    };
    duringPublish = () => {
      f.replica.save([{ id: f.binding.itemId, kind: f.binding.kind, set: { "/title": "ordinary progress" } }]);
    };
    const prepared = await prepareNativeAuthor(f.store, f.replica.device, input, resources, Date.now());
    expect(f.replica.nativeCommit(prepared, f.guard).value.kind).toBe("needs-preparation");
    await f.store.durable();
    expect(f.store.get(f.binding.itemId)?.val).toMatchObject({ body: "abcA", title: "ordinary progress" });
    resources.release();
    const retried = await f.engine.submit(input);
    expect(retried.kind).toBe("ready");
    expect(f.store.get(f.binding.itemId)?.val).toMatchObject({ body: "abcAX", title: "ordinary progress" });
  } finally {
    resources.release();
    await f.close();
  }
});

test("an abandoned native preparation cannot publish after its file pins have been released", async () => {
  const f = await coreNativeFixture();
  const resources = new NativeResources(
    f.files,
    f.binding,
    f.signer.ref.localAuthorityId,
    new AbortController().signal,
  );
  try {
    const update = withNativeDocument(f.replica.textState(f.binding.itemId, "/body"), (document) => {
      document.clientID = f.opened.context.writer.clientID;
      document.getText("t").insert(4, "B");
      return encodeNativeState(document);
    });
    const prepared = await prepareNativeAuthor(
      f.store,
      f.replica.device,
      {
        context: f.opened.context,
        signer: f.signer,
        admission: f.admission,
        memberSequence: 2,
        update,
      },
      resources,
      Date.now(),
    );
    expect(prepared.kind).toBe("prepared");
    const before = f.store.pending();
    resources.release();
    expect(() => f.replica.nativeCommit(prepared, f.guard)).toThrow(NativeOwnerClosedError);
    expect(f.store.pending()).toEqual(before);
    expect(f.store.get(f.binding.itemId)?.val.body).toBe("abcA");
  } finally {
    resources.release();
    await f.close();
  }
});
