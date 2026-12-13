import { expect, test } from "bun:test";
import { NativeEvidenceUnavailable } from "pstdio-records";
import { nativeEngineFixture, nativeFrame } from "./engine.fixture";

test("an unavailable retained body narrows native replay to unknown while generic writes continue", async () => {
  let unavailable = false;
  const f = await nativeEngineFixture((io) => ({
    ...io,
    read(ref) {
      if (unavailable && ref.kind === "completed-save")
        throw new NativeEvidenceUnavailable(new Error("Owned evidence is temporarily unavailable"));
      return io.read(ref);
    },
  }));
  try {
    const opened = await f.openNative("temporarily-unavailable");
    const update = nativeFrame(opened.state, opened.context.writer.clientID, (text) => text.insert(3, "A"));
    const input = { context: opened.context, update, signer: f.signer, admission: f.admission, memberSequence: 1 };
    const ready = await f.engine.submit(input);
    expect(ready.kind).toBe("ready");
    unavailable = true;
    const unknown = await f.engine.submit(input);
    expect(unknown.kind).toBe("unknown");
    expect(f.replica.pendingCount()).toBe(1);
    f.replica.save([{ id: "generic-during-outage", kind: f.binding.kind, set: { "/title": "progress" } }]);
    await f.store.durable();
    expect(f.store.get("generic-during-outage")?.val.title).toBe("progress");
    unavailable = false;
    const restored = await f.engine.submit(input);
    expect(restored.kind).toBe("ready");
    expect(restored.kind === "ready" && ready.kind === "ready" && restored.save.id === ready.save.id).toBe(true);
    expect(f.replica.pendingCount()).toBe(2);
  } finally {
    await f.close();
  }
});
