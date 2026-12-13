import { expect, test } from "bun:test";
import { NativeEngine } from "./engine";
import { coreNativeFixture } from "./engine.fixture";
import { encodeNativeState, withNativeDocument } from "./graph";
import { nativeFieldAddress, nativeRows } from "./metadata";
import { nativeWriterId } from "./open";

test("original child registration is idempotent and preserves its pre-edit signed family", async () => {
  const f = await coreNativeFixture();
  try {
    const exposure = await f.engine.snapshot({ context: f.opened.context, signer: f.signer, admission: f.admission });
    if (exposure.kind !== "snapshot") throw new Error("Expected prepared exposure");
    const draftUUID = crypto.randomUUID();
    const input = {
      basis: exposure.exposureBasis,
      family: f.opened.context.family,
      writer: { draftUUID, clientID: nativeWriterId(f.opened.context.family, draftUUID) },
      lineageId: "original-child",
      originalState: exposure.state,
      parents: [],
      signer: f.signer,
      admission: f.admission,
    };
    const registered = await f.engine.registerChild(input);
    expect(registered.kind).toBe("registered");
    if (registered.kind !== "registered") throw new Error("Expected registration");
    expect(registered.context.family).toEqual(input.family);
    expect(registered.context.writer).toEqual(input.writer);
    const lineages = [...nativeRows(f.store, "native-lineage", nativeFieldAddress(f.binding))];
    expect(await f.engine.registerChild(input)).toEqual(registered);
    expect([...nativeRows(f.store, "native-lineage", nativeFieldAddress(f.binding))]).toEqual(lineages);
    expect([...nativeRows(f.store, "native-intent", registered.context.lineageId)]).toEqual([]);
    await expect(f.engine.registerChild({ ...input, originalState: f.opened.state })).rejects.toThrow(
      "authenticated history",
    );
    const resumed = await f.engine.resume({ context: registered.context, signer: f.signer, admission: f.admission });
    expect(resumed.kind).toBe("snapshot");
    if (resumed.kind === "snapshot") expect(resumed.context).toEqual(registered.context);
    const nextUUID = crypto.randomUUID();
    const grandchild = await f.engine.registerChild({
      ...input,
      basis: registered.context.basis,
      family: registered.context.family,
      lineageId: "original-grandchild",
      writer: { draftUUID: nextUUID, clientID: nativeWriterId(registered.context.family, nextUUID) },
    });
    expect(grandchild.kind).toBe("registered");
    if (grandchild.kind !== "registered") throw new Error("Expected same-family original child basis");
    expect(grandchild.context.family).toEqual(registered.context.family);
    expect(
      (await f.engine.resume({ context: grandchild.context, signer: f.signer, admission: f.admission })).kind,
    ).toBe("snapshot");
  } finally {
    await f.close();
  }
});

test("valid original-family registration retries an ordinary owning-lineage change without rebasing its view", async () => {
  const f = await coreNativeFixture();
  let engine: NativeEngine | undefined;
  try {
    let turns = 0;
    engine = new NativeEngine({
      replica: f.replica,
      files: f.files,
      finalize: async (request, mutate) => {
        if (request.operation === "register-child" && ++turns === 1) {
          const update = withNativeDocument(f.replica.textState(f.binding.itemId, "/body"), (document) => {
            document.clientID = f.opened.context.writer.clientID;
            document.getText("t").insert(4, "B");
            return encodeNativeState(document);
          });
          expect(
            (
              await f.engine.submit({
                context: f.opened.context,
                signer: f.signer,
                admission: f.admission,
                memberSequence: 2,
                update,
              })
            ).kind,
          ).toBe("ready");
        }
        return f.finalize(request, mutate);
      },
    });
    const draftUUID = crypto.randomUUID();
    const registered = await engine.registerChild({
      basis: f.opened.context.basis,
      family: f.opened.context.family,
      writer: { draftUUID, clientID: nativeWriterId(f.opened.context.family, draftUUID) },
      lineageId: "original-view-after-owner-progress",
      originalState: f.opened.state,
      parents: [],
      signer: f.signer,
      admission: f.admission,
    });
    expect(registered.kind).toBe("registered");
    if (registered.kind !== "registered") throw new Error("Expected same-family original registration");
    expect(turns).toBeGreaterThan(1);
    expect(registered.context.family).toEqual(f.opened.context.family);
    expect(f.signer.verify(registered.context.basis).graph.digest).toBe(
      f.signer.verify(f.opened.context.basis).graph.digest,
    );
    const resumed = await engine.resume({ context: registered.context, signer: f.signer, admission: f.admission });
    expect(resumed.kind).toBe("snapshot");
    if (resumed.kind === "snapshot") expect(resumed.context).toEqual(registered.context);
  } finally {
    await engine?.close();
    await f.close();
  }
});

test("an exact recorded parent supplies original history before acceptance and an unrecorded prefix stays unavailable", async () => {
  const f = await coreNativeFixture();
  try {
    const draftUUID = crypto.randomUUID();
    const input = {
      basis: f.opened.context.basis,
      family: f.opened.context.family,
      writer: { draftUUID, clientID: nativeWriterId(f.opened.context.family, draftUUID) },
      lineageId: "recorded-parent-child",
      originalState: f.replica.textState(f.binding.itemId, "/body")!,
      parents: [{ context: f.opened.context, memberSequence: 1 }],
      signer: f.signer,
      admission: f.admission,
    };
    expect(
      (await f.engine.registerChild({ ...input, parents: [{ context: f.opened.context, memberSequence: 2 }] })).kind,
    ).toBe("unknown");
    const registered = await f.engine.registerChild(input);
    expect(registered.kind).toBe("registered");
    if (registered.kind !== "registered") throw new Error("Expected exact parent registration");
    expect(f.signer.verify(registered.context.basis).requirements.length).toBe(1);
    const before = registered.context;
    const assigned = await f.assign();
    f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...assigned }]);
    f.replica.orderer = null;
    await f.store.durable();
    expect(await f.engine.registerChild(input)).toEqual({ kind: "registered", context: before });
  } finally {
    await f.close();
  }
});
