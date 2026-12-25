import { expect, test } from "bun:test";
import { coreNativeFixture } from "./engine.fixture";
import { NativeEvidenceUnavailable } from "./evidence-types";

test.each([
  "original",
  "changed request",
] as const)("retired native replay with an unavailable original file preserves %s identity", async (request) => {
  let missing: string | undefined;
  const f = await coreNativeFixture((io) => ({
    ...io,
    read(ref) {
      if (ref.sha256 === missing)
        throw new NativeEvidenceUnavailable(new Error("Owned original file is temporarily unavailable"));
      return io.read(ref);
    },
  }));
  try {
    const before = f.replica.meta();
    f.replica.applyBatches([
      {
        seq: before.appliedSeq + 1,
        counter: 1,
        device: "ordinary-other-writer",
        saves: [
          {
            id: "ordinary-other-writer:delete",
            device: "ordinary-other-writer",
            base: before.appliedPos,
            at: 1,
            changes: [{ id: f.binding.itemId, kind: f.binding.kind, del: true }],
          },
        ],
      },
    ]);
    await f.store.durable();
    const retained = f.store.nativeMetadataPage("native-intent", f.opened.context.lineageId);
    const intent = retained[0];
    if (intent?.type !== "native-intent") throw new Error("Expected the actual retained native request");
    missing = intent.original.file.sha256;
    const input = {
      context: f.opened.context,
      signer: f.signer,
      admission: f.admission,
      memberSequence: 1,
      update: f.update,
    };
    if (request === "changed request")
      await expect(
        f.engine.submit({
          ...input,
          changes: [{ id: f.binding.itemId, kind: f.binding.kind, set: { "/title": "different request" } }],
        }),
      ).rejects.toThrow("different atomic request");
    else expect((await f.engine.submit(input)).kind).toBe("retired");
    expect(f.store.nativeMetadataPage("native-intent", f.opened.context.lineageId)).toEqual(retained);
  } finally {
    await f.close();
  }
});
