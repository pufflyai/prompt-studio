import { expect, test } from "bun:test";
import { textEdit } from "../core/text";
import { coreNativeFixture } from "./engine.fixture";
import { encodeNativeState, withNativeDocument } from "./graph";
import { nativeFieldAddress, nativeRows, readNative } from "./metadata";
import { nativeWriterId } from "./open";

test("birthless exposed deletion retains provenance while an older clean child stays independent", async () => {
  const f = await coreNativeFixture();
  try {
    const initial = await f.assign();
    f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...initial }]);
    f.replica.orderer = null;
    await f.store.durable();
    const clean = await f.engine.snapshot({ context: f.opened.context, signer: f.signer, admission: f.admission });
    if (clean.kind !== "snapshot") throw new Error("Expected clean prepared view");
    const draftUUID = crypto.randomUUID();
    const child = await f.engine.registerChild({
      basis: clean.exposureBasis,
      family: clean.context.family,
      writer: { draftUUID, clientID: nativeWriterId(clean.context.family, draftUUID) },
      lineageId: "older-clean-child",
      originalState: clean.state,
      parents: [],
      signer: f.signer,
      admission: f.admission,
    });
    if (child.kind !== "registered") throw new Error("Expected original child registration");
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
          text: { "/body": textEdit(clean.state, "acA", 88) },
        },
      ],
      { conditional: true, base: 0 },
    );
    const exposed = await f.engine.snapshot({ context: clean.context, signer: f.signer, admission: f.admission });
    if (exposed.kind !== "snapshot") throw new Error("Expected file-backed deletion exposure");
    const update = withNativeDocument(exposed.state, (document) => encodeNativeState(document));
    const input = { context: clean.context, signer: f.signer, admission: f.admission, memberSequence: 2, update };
    expect((await f.engine.submit(input)).kind).toBe("held");
    const intent = [...nativeRows(f.store, "native-intent", clean.context.lineageId)].find(
      (row) => row.sequence === 2,
    )!;
    expect(intent.requirements).toEqual(f.signer.verify(exposed.exposureBasis).requirements);
    const assigned = await f.assign();
    f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...assigned }]);
    await f.store.durable();
    expect(await f.replica.outcome(generic.id)).toMatchObject({ status: "refused" });
    expect(readNative(f.store, "native-lineage", nativeFieldAddress(f.binding), clean.context.lineageId)?.status).toBe(
      "retired",
    );
    expect((await f.engine.submit(input)).kind).toBe("retired");
    const own = withNativeDocument(clean.state, (document) => {
      document.clientID = child.context.writer.clientID;
      document.getText("t").insert(4, "C");
      return encodeNativeState(document);
    });
    expect(
      (
        await f.engine.submit({
          context: child.context,
          signer: f.signer,
          admission: f.admission,
          memberSequence: 1,
          update: own,
        })
      ).kind,
    ).toBe("ready");
    expect([...nativeRows(f.store, "native-intent", child.context.lineageId)][0]!.requirements).toEqual([]);
  } finally {
    await f.close();
  }
});

for (const history of ["accepted", "pending-prefix"] as const)
  for (const edit of ["insertion", "deletion"] as const)
    test(`a later ${edit} producer cannot claim carried ${history} history that its receiver actually used`, async () => {
      const f = await coreNativeFixture();
      try {
        const first = await f.assign();
        f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...first }]);
        f.replica.orderer = null;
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
        const predecessor = f.replica.save([
          {
            id: f.binding.itemId,
            kind: f.binding.kind,
            text: { "/body": textEdit(f.replica.textState(f.binding.itemId, "/body"), "abcAP", 88) },
          },
        ]);
        if (history === "accepted") {
          const assigned = await f.assign();
          f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...assigned }]);
          f.replica.orderer = null;
        }
        const original = await f.engine.snapshot({
          context: f.opened.context,
          signer: f.signer,
          admission: f.admission,
        });
        if (original.kind !== "snapshot") throw new Error("Expected the received predecessor graph");
        const update = withNativeDocument(original.state, (document) => {
          document.clientID = f.opened.context.writer.clientID;
          document.getText("t").insert(5, "C");
          return encodeNativeState(document);
        });
        const later = f.replica.save(
          [
            {
              id: f.binding.itemId,
              kind: f.binding.kind,
              set: { "/title": "local" },
              text: { "/body": textEdit(original.state, edit === "insertion" ? "abcAPZ" : "acAP", 99) },
            },
          ],
          { conditional: true, base: 0 },
        );
        expect(
          (await f.engine.snapshot({ context: f.opened.context, signer: f.signer, admission: f.admission })).kind,
        ).toBe("snapshot");
        const input = {
          context: f.opened.context,
          signer: f.signer,
          admission: f.admission,
          memberSequence: 2,
          update,
        };
        expect((await f.engine.submit(input)).kind).toBe("held");
        const requirements = f.signer.verify(original.exposureBasis).requirements;
        expect(
          [...nativeRows(f.store, "native-intent", input.context.lineageId)].find((row) => row.sequence === 2)!
            .requirements,
        ).toEqual(requirements);
        const assigned = await f.assign();
        f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...assigned }]);
        f.replica.orderer = null;
        await f.store.durable();
        expect(await f.replica.outcome(predecessor.id)).toMatchObject({ status: "synced" });
        expect(await f.replica.outcome(later.id)).toMatchObject({ status: "refused" });
        expect((await f.engine.submit(input)).kind).toBe("ready");
        expect(
          [...nativeRows(f.store, "native-intent", input.context.lineageId)].find((row) => row.sequence === 2)!
            .requirements,
        ).toEqual(requirements);
      } finally {
        await f.close();
      }
    });

test("an unused same-lineage exposure remains completion support and can be recomputed after refusal", async () => {
  const f = await coreNativeFixture();
  try {
    const initial = await f.assign();
    f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...initial }]);
    f.replica.orderer = null;
    await f.store.durable();
    const clean = f.replica.textState(f.binding.itemId, "/body")!;
    const update = withNativeDocument(clean, (document) => {
      document.clientID = f.opened.context.writer.clientID;
      document.getText("t").insert(4, "C");
      return encodeNativeState(document);
    });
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
          text: { "/body": textEdit(clean, "abcAG", 88) },
        },
      ],
      { conditional: true, base: 0 },
    );
    expect(
      (await f.engine.snapshot({ context: f.opened.context, signer: f.signer, admission: f.admission })).kind,
    ).toBe("snapshot");
    const input = { context: f.opened.context, signer: f.signer, admission: f.admission, memberSequence: 2, update };
    expect((await f.engine.submit(input)).kind).toBe("held");
    expect(
      [...nativeRows(f.store, "native-intent", input.context.lineageId)].find((row) => row.sequence === 2)!
        .requirements,
    ).toEqual([]);
    const assigned = await f.assign();
    f.replica.applyBatches([{ seq: f.replica.meta().appliedSeq + 1, device: f.replica.device, ...assigned }]);
    await f.store.durable();
    expect(await f.replica.outcome(generic.id)).toMatchObject({ status: "refused" });
    expect((await f.engine.submit(input)).kind).toBe("ready");
  } finally {
    await f.close();
  }
});
