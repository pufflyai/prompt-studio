import { afterAll, beforeAll, expect, test } from "bun:test";
import { sealBlob, sealState, sealUpdate } from "pstdio-sync/encryption";
import { createDocumentRelay, fetchSyncSpaces, retireRelayDocument } from "pstdio-sync/relay";
import { startRelay } from "../service";
import { createTransportFixture } from "./integration-fixture";

const fixture = createTransportFixture();
beforeAll(() => fixture.initialize(), process.platform === "linux" ? 10_000 : undefined);
afterAll(() => fixture.close());
const day = 86_400_000;

test("a retired document releases its blob graph to relay cleanup and other documents keep theirs", async () => {
  const context = await fixture.context();
  const relay = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
  const manager = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: context.managerHandler });
  const controller = new AbortController();
  try {
    // Folder copy catalogs lived in each account's private space.
    const { personal: space } = await fetchSyncSpaces({
      managerOrigin: manager.url.origin,
      credential: context.device.token,
      ...context.scope,
    });
    const open = async (name: string) => {
      const documentId = await space.documentId(name);
      const adapter = createDocumentRelay({
        origin: relay.url.origin,
        space,
        documentId,
        token: async () => context.token,
        signal: controller.signal,
      });
      return { documentId, adapter, blobs: await adapter.manifestBlobs() };
    };
    const graph = async (blobs: Awaited<ReturnType<typeof open>>["blobs"], text: string) => {
      const child = await sealBlob(space, new TextEncoder().encode(`${text} chunk`));
      const root = await sealBlob(space, new TextEncoder().encode(`${text} root`));
      await blobs.put(child.blobId, child.bytes, []);
      await blobs.put(root.blobId, root.bytes, [child.blobId]);
      return { root, child };
    };

    const retired = await open("retired catalog");
    const kept = await open("live notes");
    const old = await graph(retired.blobs, "state");
    const recent = await graph(retired.blobs, "update");
    const live = await graph(kept.blobs, "live");
    // Folder copies kept roots in both latest states and updates after them.
    await retired.adapter.replace(
      await sealState(space, retired.documentId, {
        baseStateId: null,
        through: 0,
        state: new Uint8Array([0, 0]),
        summary: new Uint8Array([0]),
        blobIds: [old.root.blobId],
      }),
    );
    await retired.adapter.update(
      await sealUpdate(space, retired.documentId, new Uint8Array([0, 0]), [recent.root.blobId]),
    );
    await kept.adapter.update(await sealUpdate(space, kept.documentId, new Uint8Array([0, 0]), [live.root.blobId]));

    const retire = () => retireRelayDocument({ space, documentId: retired.documentId, relay: retired.adapter });
    expect(await retire()).toBe("retired");
    const { state } = await retired.adapter.read(Number.MAX_SAFE_INTEGER);
    // Repeating it on a later start keeps the retired state instead of writing another.
    expect(await retire()).toBe("retired");
    expect((await retired.adapter.read(Number.MAX_SAFE_INTEGER)).state?.stateId).toBe(state!.stateId);
    const unused = await open("never written");
    expect(await retireRelayDocument({ space, documentId: unused.documentId, relay: unused.adapter })).toBe("absent");

    // The first pass removes the covered envelopes and starts their blobs' grace period; the next one removes them.
    await context.sync.cleanup(new Date(Date.now() + 8 * day));
    await context.sync.cleanup(new Date(Date.now() + 16 * day));
    for (const blob of [old.root, old.child, recent.root, recent.child])
      await expect(retired.blobs.get(blob.blobId, blob.bytes.length)).rejects.toThrow();
    for (const blob of [live.root, live.child])
      expect(await kept.blobs.get(blob.blobId, blob.bytes.length)).toEqual(blob.bytes);
  } finally {
    controller.abort();
    await Promise.all([relay.stop(true), manager.stop(true)]);
    await context.close();
  }
});
