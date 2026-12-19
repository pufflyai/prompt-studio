import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { BUCKETS, bucketOf } from "pstdio-records";
import { decode, decodePagePayload, manifestSchema } from "pstdio-records-sync/testing";
import { openBlob, openState } from "pstdio-sync/encryption";
import { createDocumentRelay, createLiveConnection } from "pstdio-sync/relay";
import { assetRelayFixture } from "./asset-relay.fixture";
import { managerAssetFixture } from "./manager-assets.fixture";

setDefaultTimeout(60_000);
const fixture = assetRelayFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("flat roots retain canonical and unchanged page assets across real seven-day maintenance and cold manager bootstrap", async () => {
  const f = await fixture.setup();
  const a = await managerAssetFixture(f.context, f.a.input.owner);
  const b = await managerAssetFixture(f.context, f.a.input.owner);
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let armed = false;
  let roots: string[] = [];
  const proxy = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(input) {
      const url = new URL(input.url);
      if (armed && url.pathname.includes("/documents/") && url.pathname.endsWith("/read")) {
        armed = false;
        entered.resolve();
        await release.promise;
      }
      if (url.pathname.endsWith("/state")) roots = (await input.clone().json()).blobIds;
      return fetch(`${f.server.url.origin}${url.pathname}${url.search}`, {
        method: input.method,
        headers: input.headers,
        body: input.body,
      });
    },
  });
  const controller = new AbortController();
  const live = createLiveConnection({
    origin: f.server.url.origin,
    projectId: a.owner.projectId,
    access: async () => a.access,
    signal: controller.signal,
    protocolVersion: 3,
  });
  try {
    for (const manager of [a, b]) await manager.records.registerKinds({ ...manager.owner, kinds: { attachment: {} } });
    const link = await a.records.connectSpace({
      projectId: a.owner.projectId,
      syncSpace: f.space,
      origin: proxy.url.origin,
      live,
      access: async () => a.access,
      compact: false,
    });
    const assets = a.records.forAssets(a.owner);
    const records = a.records.forOwner(a.owner);
    const canonical = await assets.stage({ operationId: "canonical", source: new Blob(["canonical A"]) });
    const unchanged = await assets.stage({ operationId: "unchanged", source: new Blob(["unchanged C"]) });
    const pending = await assets.stage({ operationId: "pending", source: new Blob(["pending visible B"]) });
    const ids = ["canonical", "unchanged", "unrelated"];
    const bucket = (id: string) => bucketOf(`${a.owner.ownerId}:${id}`, BUCKETS);
    expect(new Set(ids.map(bucket)).size).toBe(3);
    await records.commit({
      operationId: "first",
      edits: [
        { id: ids[0]!, kind: "attachment", replace: { file: { $asset: canonical } } },
        { id: ids[1]!, kind: "attachment", replace: { file: { $asset: unchanged } } },
      ],
    });
    await link.synchronize();
    const documentId = await f.space.documentId("records-v2");
    const relay = createDocumentRelay({
      origin: f.server.url.origin,
      space: f.space,
      documentId,
      token: async () => a.access.token,
      signal: controller.signal,
      protocolVersion: 2,
    });
    expect(await link.buildLatestState()).toBe(true);
    const first = (await relay.read(0)).state!;
    const firstManifest = manifestSchema.parse(
      decode(await openState(f.space, documentId, first, await relay.state(first))),
    );
    await records.commit({
      operationId: "unrelated",
      edits: [{ id: ids[2]!, kind: "attachment", replace: { title: "advance another page" } }],
    });
    await link.synchronize();
    armed = true;
    const publishing = link.buildLatestState();
    await Promise.race([
      entered.promise,
      publishing.then(() => {
        throw new Error("Expected the state builder's authoritative read");
      }),
    ]);
    await records.commit({
      operationId: "pending-replacement",
      edits: [{ id: ids[0]!, kind: "attachment", replace: { file: { $asset: pending } } }],
    });
    expect((await records.get(ids[0]!))?.value.file).toEqual({ $asset: pending });
    expect(link.status().pending).toBe(true);
    release.resolve();
    expect(await publishing).toBe(true);
    const current = (await relay.read(0)).state!;
    const manifest = manifestSchema.parse(
      decode(await openState(f.space, documentId, current, await relay.state(current))),
    );
    for (const id of ids.slice(0, 2))
      expect(manifest.pages[String(bucket(id))]).toBe(firstManifest.pages[String(bucket(id))]);
    const pageId = manifest.pages[String(bucket(ids[0]!))]!;
    const page = await decodePagePayload(await openBlob(f.space, pageId, await relay.blobs!.get(pageId)));
    expect(page.records.find((row) => row.id === `${a.owner.ownerId}:${ids[0]}`)?.val.file).toEqual({
      $asset: canonical,
    });
    for (const pageId of Object.values(manifest.pages)) {
      const contents = await decodePagePayload(await openBlob(f.space, pageId, await relay.blobs!.get(pageId)));
      expect(roots).toContain(pageId);
      for (const reference of contents.assets) expect(roots).toContain(reference.blobId);
    }
    await link.synchronize();
    const before = await fixture.objectKeys();
    const day = 86_400_000;
    await f.context.sync.cleanup(new Date(Date.now() + 8 * day));
    await f.context.sync.cleanup(new Date(Date.now() + 16 * day));
    expect((await relay.read(0)).status).toBe("state-required");
    expect((await relay.read(0)).state?.stateId).toBe(current.stateId);
    await expect(relay.state(first)).rejects.toThrow();
    const remaining = new Set(await fixture.objectKeys());
    expect(before.some((key) => !remaining.has(key))).toBe(true);
    const cold = await b.records.connectSpace({
      projectId: b.owner.projectId,
      syncSpace: f.space,
      origin: f.server.url.origin,
      access: async () => b.access,
      compact: false,
    });
    await cold.synchronize();
    const peer = b.records.forAssets(b.owner);
    expect((await b.records.forOwner(b.owner).get(ids[0]!))?.value.file).toEqual({ $asset: pending });
    expect(await new Response(await peer.read(canonical)).text()).toBe("canonical A");
    expect(await new Response(await peer.read(unchanged)).text()).toBe("unchanged C");
    expect(await new Response(await peer.read(pending)).text()).toBe("pending visible B");
  } finally {
    release.resolve();
    await Promise.all([a.close(), b.close()]);
    controller.abort();
    await live.done;
    await proxy.stop(true);
    await f.close();
  }
});
