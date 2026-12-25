import { expect, test } from "bun:test";
import { textEdit } from "../core/text";
import { coreNativeFixture } from "./engine.fixture";
import { encodeNativeState, withNativeDocument } from "./graph";
import { nativeFieldAddress, nativeRows } from "./metadata";

test("prepared resume preserves the registered original and identical exposure polls reuse their roots", async () => {
  const f = await coreNativeFixture();
  try {
    const input = { context: f.opened.context, signer: f.signer, admission: f.admission };
    const first = await f.engine.resume(input);
    expect(first.kind).toBe("snapshot");
    if (first.kind !== "snapshot") throw new Error("Expected prepared actual view");
    expect(first.context).toEqual(f.opened.context);
    expect(first.context.writer).toEqual(f.opened.context.writer);
    const bases = [...nativeRows(f.store, "native-basis", nativeFieldAddress(f.binding))];
    const intents = [...nativeRows(f.store, "native-intent", f.opened.context.lineageId)];
    const again = await f.engine.snapshot(input);
    expect(again).toEqual(first);
    expect([...nativeRows(f.store, "native-basis", nativeFieldAddress(f.binding))]).toEqual(bases);
    expect([...nativeRows(f.store, "native-intent", f.opened.context.lineageId)]).toEqual(intents);
    expect((await f.engine.resume({ ...input, context: { ...input.context, lineageId: "unregistered" } })).kind).toBe(
      "unknown",
    );
  } finally {
    await f.close();
  }
});

test("acceptance preserves the frozen original requirements when the same held frame is reclassified", async () => {
  const f = await coreNativeFixture();
  try {
    const first = await f.assign();
    f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...first }]);
    f.replica.orderer = null;
    f.replica.save([
      {
        id: f.binding.itemId,
        kind: f.binding.kind,
        text: { "/body": textEdit(f.replica.textState(f.binding.itemId, "/body"), "abcAG", 88) },
      },
    ]);
    const view = await f.engine.snapshot({ context: f.opened.context, signer: f.signer, admission: f.admission });
    if (view.kind !== "snapshot") throw new Error("Expected actual prepared view");
    const update = withNativeDocument(view.state, (document) => {
      document.clientID = f.opened.context.writer.clientID;
      document.getText("t").insert(5, "Z");
      return encodeNativeState(document);
    });
    const input = { context: f.opened.context, signer: f.signer, admission: f.admission, memberSequence: 2, update };
    expect((await f.engine.submit(input)).kind).toBe("held");
    const original = [...nativeRows(f.store, "native-intent", input.context.lineageId)].find(
      (row) => row.sequence === 2,
    )!;
    expect(original.requirements.length).toBe(1);
    const assigned = await f.assign();
    f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...assigned }]);
    f.replica.orderer = null;
    await f.store.durable();
    expect((await f.engine.submit(input)).kind).toBe("ready");
    expect(
      [...nativeRows(f.store, "native-intent", input.context.lineageId)].find((row) => row.sequence === 2)!
        .requirements,
    ).toEqual(original.requirements);
  } finally {
    await f.close();
  }
});

test("an original unaccepted basis becomes eligible through actual ordered graph coverage without rebasing", async () => {
  const f = await coreNativeFixture();
  try {
    const first = await f.assign();
    f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...first }]);
    f.replica.orderer = null;
    f.replica.save([
      {
        id: f.binding.itemId,
        kind: f.binding.kind,
        text: { "/body": textEdit(f.replica.textState(f.binding.itemId, "/body"), "abcAG", 88) },
      },
    ]);
    const original = await f.engine.open({
      binding: f.binding,
      signer: f.signer,
      admission: f.admission,
      lineageId: "unaccepted-view",
      familyId: "unaccepted-family",
      draftUUID: crypto.randomUUID(),
    });
    expect(f.signer.verify(original.context.basis).accepted).toBe(false);
    const assigned = await f.assign();
    f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...assigned }]);
    f.replica.orderer = null;
    await f.store.durable();
    const resumed = await f.engine.resume({ context: original.context, signer: f.signer, admission: f.admission });
    expect(resumed.kind).toBe("snapshot");
    if (resumed.kind === "snapshot") expect(resumed.context).toEqual(original.context);
    expect(f.signer.verify(original.context.basis).accepted).toBe(false);
    const update = textEdit(original.state, "abcAGX", original.context.writer.clientID);
    expect(
      (
        await f.engine.submit({
          context: original.context,
          signer: f.signer,
          admission: f.admission,
          memberSequence: 1,
          update,
        })
      ).kind,
    ).toBe("ready");
  } finally {
    await f.close();
  }
});

test("later exposed generic insertion freezes its actual original dependency and refusal retires that frame", async () => {
  const f = await coreNativeFixture();
  try {
    const initial = await f.assign();
    f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...initial }]);
    f.replica.orderer = null;
    await f.store.durable();
    f.replica.applyBatches([
      {
        seq: f.replica.meta().appliedSeq + 1,
        counter: 1,
        device: "ordinary-other-writer",
        saves: [
          {
            id: "ordinary-other-writer:title",
            device: "ordinary-other-writer",
            base: 0,
            at: 1,
            changes: [{ id: f.binding.itemId, kind: f.binding.kind, set: { "/title": "remote" } }],
          },
        ],
      },
    ]);
    const generic = f.replica.save(
      [
        {
          id: f.binding.itemId,
          kind: f.binding.kind,
          set: { "/title": "local" },
          text: { "/body": textEdit(f.replica.textState(f.binding.itemId, "/body"), "abcAG", 88) },
        },
      ],
      { conditional: true, base: 0 },
    );
    const exposed = await f.engine.snapshot({ context: f.opened.context, signer: f.signer, admission: f.admission });
    if (exposed.kind !== "snapshot") throw new Error("Expected prepared pending exposure");
    const basis = f.signer.verify(exposed.exposureBasis);
    expect(basis.requirements.length).toBe(1);
    const input = {
      context: f.opened.context,
      signer: f.signer,
      admission: f.admission,
      memberSequence: 2,
      update: withNativeDocument(exposed.state, (document) => {
        document.clientID = f.opened.context.writer.clientID;
        document.getText("t").insert(5, "Z");
        return encodeNativeState(document);
      }),
    };
    expect((await f.engine.submit(input)).kind).toBe("held");
    const intent = [...nativeRows(f.store, "native-intent", f.opened.context.lineageId)].find(
      (row) => row.sequence === 2,
    )!;
    expect(intent.requirements).toEqual(basis.requirements);
    const pending = await f.assign();
    f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...pending }]);
    await f.store.durable();
    expect(f.store.pending().some(({ save }) => save.id === generic.id)).toBe(false);
    expect(await f.replica.outcome(generic.id)).toMatchObject({ status: "refused" });
    expect((await f.engine.submit(input)).kind).toBe("retired");
    expect(intent.rawHash).toBe(
      [...nativeRows(f.store, "native-intent", f.opened.context.lineageId)].find((row) => row.sequence === 2)!.rawHash,
    );
  } finally {
    await f.close();
  }
});
