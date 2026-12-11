import { Database } from "bun:sqlite";
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import { createDocumentRelay, createLiveConnection } from "pstdio-sync/relay";
import { createSpaceAssetTransfers } from "../records/assets";
import { assetRelayFixture } from "./asset-relay.fixture";
import { managerAssetFixture } from "./manager-assets.fixture";

setDefaultTimeout(60_000);
const fixture = assetRelayFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("a retained public transfer resolves the current relay binding and uploads before its completion returns", async () => {
  const f = await fixture.setup();
  try {
    let binding: { provider: ReturnType<typeof f.provider>; signal: AbortSignal } | undefined;
    Object.assign(f.a.input, { transport: async () => binding });
    const transfers = createSpaceAssetTransfers(f.a.input);
    const source = new Blob(["offline then attached"], { type: "text/plain" });
    const expected = await transfers.stage("same-operation", source);
    expect(await f.a.references.get("example.files", expected)).toBeUndefined();
    const controller = new AbortController();
    binding = { provider: f.provider(f.a), signal: controller.signal };
    expect(await transfers.stage("same-operation", source)).toEqual(expected);
    const reference = await f.a.references.get("example.files", expected);
    expect(reference).toBeDefined();
    await f
      .provider(f.b)
      .ingest([{ ownerId: "example.files", asset: expected }], [reference!], AbortSignal.timeout(30_000));
    expect(await new Response(await f.b.raw.read(expected)).text()).toBe("offline then attached");
    await transfers.verifyComplete([expected]);
  } finally {
    await f.close();
  }
});

test("actual Records managers deliver offline and attached assets to a cold project/private peer and recover bytes after reopen", async () => {
  for (const personal of [false, true]) {
    const f = await fixture.setup(personal);
    const a = await managerAssetFixture(f.context, f.a.input.owner);
    const b = await managerAssetFixture(f.context, f.a.input.owner);
    const errors: unknown[] = [];
    let phase = "offline staging";
    try {
      for (const manager of [a, b])
        await manager.records.registerKinds({ ...manager.owner, kinds: { attachment: {} } });
      const assetsA = a.records.forAssets(a.owner);
      const recordsA = a.records.forOwner(a.owner);
      const offline = await assetsA.stage({ operationId: "offline", source: new Blob(["offline immutable bytes"]) });
      await recordsA.commit({
        operationId: "offline-record",
        edits: [{ id: "offline", kind: "attachment", replace: { file: { $asset: offline } } }],
      });
      const connect = (manager: typeof a) =>
        manager.records.connectSpace({
          projectId: manager.owner.projectId,
          space: manager.owner.space,
          syncSpace: f.space,
          origin: f.server.url.origin,
          access: async () => manager.access,
          compact: false,
          onError: (error) => errors.push(error),
        });
      phase = "sender connection";
      const linkA = await connect(a);
      phase = "attached staging";
      const online = await assetsA.stage({
        operationId: "online",
        source: new Blob(["attached immutable bytes"], { type: "text/plain" }),
      });
      await recordsA.commit({
        operationId: "online-record",
        edits: [{ id: "online", kind: "attachment", replace: { file: { $asset: online } } }],
      });
      await linkA.synchronize();
      phase = "cold receiver connection";
      const assetsB = b.records.forAssets(b.owner);
      const linkB = await connect(b);
      await linkB.synchronize();
      phase = "receiver record exposure";
      expect((await b.records.forOwner(b.owner).get("offline"))?.value.file).toEqual({ $asset: offline });
      expect((await b.records.forOwner(b.owner).get("online"))?.value.file).toEqual({ $asset: online });
      phase = "receiver offline asset read";
      expect(await new Response(await assetsB.read(offline)).text()).toBe("offline immutable bytes");
      phase = "receiver attached asset read";
      expect(await new Response(await assetsB.read(online)).text()).toBe("attached immutable bytes");
      phase = "other owner denial";
      await expect(b.records.forAssets({ ...b.owner, ownerId: "other.files" }).read(online)).rejects.toThrow("missing");
      phase = "receiver reopen";
      await b.reopen(true);
      const reopenedAssets = b.records.forAssets(b.owner);
      const reopened = await connect(b);
      await reopened.synchronize();
      expect(await new Response(await reopenedAssets.read(offline)).text()).toBe("offline immutable bytes");
      expect(await new Response(await reopenedAssets.read(online)).text()).toBe("attached immutable bytes");
      expect(errors).toEqual([]);
    } catch (error) {
      throw new Error(`${personal ? "private" : "project"} manager asset ${phase}`, { cause: error });
    } finally {
      await Promise.all([a.close(), b.close()]);
      await f.close();
    }
  }
});

test("manager teardown drains byte work and streams without admitting an interrupted relay completion", async () => {
  const f = await fixture.setup();
  const a = await managerAssetFixture(f.context, f.a.input.owner);
  const reached = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const proxy = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(input) {
      if (input.method === "PUT") {
        reached.resolve();
        await input.arrayBuffer().catch(() => undefined);
        await release.promise;
        return new Response(null, { status: 503 });
      }
      const url = new URL(input.url);
      return fetch(`${f.server.url.origin}${url.pathname}${url.search}`, {
        method: input.method,
        headers: input.headers,
        body: input.body,
      });
    },
  });
  const liveController = new AbortController();
  const live = createLiveConnection({
    origin: f.server.url.origin,
    projectId: a.owner.projectId,
    access: async () => a.access,
    signal: liveController.signal,
    protocolVersion: 3,
  });
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const assets = a.records.forAssets(a.owner);
    const prior = await assets.stage({ operationId: "prior", source: new Blob([new Uint8Array(1024 * 1024)]) });
    await a.records.connectSpace({
      projectId: a.owner.projectId,
      syncSpace: f.space,
      origin: proxy.url.origin,
      live,
      access: async () => a.access,
      compact: false,
    });
    reader = (await assets.read(prior)).getReader();
    expect((await reader.read()).done).toBe(false);
    const source = new Blob(["not complete before relay upload"]);
    const staging = assets.stage({ operationId: "closing", source });
    await Promise.race([
      reached.promise,
      staging.then(
        () => {
          throw new Error("Asset stage completed before the blocked relay PUT");
        },
        (error) => {
          throw new Error("Asset stage failed before the blocked relay PUT", { cause: error });
        },
      ),
    ]);
    await a.records.close();
    await expect(staging).rejects.toThrow();
    await expect(reader.read()).rejects.toThrow();
    const db = new Database(join(a.home, "records", a.owner.projectId, "project.db"), { readonly: true });
    try {
      expect(db.query("SELECT status FROM outcomes WHERE save = ?").get("asset:example.files:closing")).toBeNull();
      expect(
        db.query("SELECT operation FROM staged WHERE owner = ? AND operation = ?").get("example.files", "closing"),
      ).toEqual({ operation: "closing" });
    } finally {
      db.close();
    }
    await expect(assets.getTransfer("closing")).rejects.toThrow();
    release.resolve();
    await a.reopen();
    await a.records.connectSpace({
      projectId: a.owner.projectId,
      syncSpace: f.space,
      origin: f.server.url.origin,
      access: async () => a.access,
      compact: false,
    });
    const retry = a.records.forAssets(a.owner);
    const expected = await retry.stage({ operationId: "closing", source });
    expect(await retry.getTransfer("closing")).toMatchObject({ status: "complete", asset: expected });
    expect(await new Response(await retry.read(expected)).text()).toBe("not complete before relay upload");
  } finally {
    release.resolve();
    reader?.releaseLock();
    await a.close();
    liveController.abort();
    await live.done;
    await proxy.stop(true);
    await f.close();
  }
});

test("public cancellation during a blocked relay upload remains cancelled after reopen without discarding immutable bytes", async () => {
  const f = await fixture.setup();
  const a = await managerAssetFixture(f.context, f.a.input.owner);
  const b = await managerAssetFixture(f.context, f.a.input.owner);
  const reached = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const proxy = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(input) {
      if (input.method === "PUT") {
        reached.resolve();
        await input.arrayBuffer().catch(() => undefined);
        await release.promise;
        return new Response(null, { status: 503 });
      }
      const url = new URL(input.url);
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
    await a.records.connectSpace({
      projectId: a.owner.projectId,
      syncSpace: f.space,
      origin: proxy.url.origin,
      live,
      access: async () => a.access,
      compact: false,
    });
    const assets = a.records.forAssets(a.owner);
    const text = "published plaintext, interrupted relay upload";
    const source = new Blob([text], { type: "text/plain" });
    const expected = {
      sha256: new Bun.CryptoHasher("sha256").update(text).digest("hex"),
      byteLength: source.size,
      mediaType: source.type,
    };
    const staging = assets.stage({ operationId: "cancel-upload", source });
    const settled = Promise.allSettled([staging]);
    await Promise.race([
      reached.promise,
      staging.then(() => {
        throw new Error("Unexpected completion before blocked relay upload");
      }),
    ]);
    expect(await assets.cancel("cancel-upload")).toMatchObject({ status: "cancelled", expected });
    const [result] = await settled;
    expect(result).toMatchObject({ status: "rejected" });
    if (result?.status === "rejected") expect(String(result.reason)).toContain("cancelled");
    const db = new Database(join(a.home, "records", a.owner.projectId, "project.db"), { readonly: true });
    let blobId: string;
    try {
      expect(db.query("SELECT status FROM outcomes WHERE save = ?").get("asset:example.files:cancel-upload")).toEqual({
        status: "asset-cancelled",
      });
      const row = db
        .query("SELECT expected FROM staged WHERE owner = ?")
        .get(JSON.stringify(["records-internal", "asset-reference", a.owner.ownerId])) as { expected: string };
      blobId = JSON.parse(row.expected).internal.current;
    } finally {
      db.close();
    }
    const relay = createDocumentRelay({
      origin: f.server.url.origin,
      space: f.space,
      documentId: await f.space.documentId("records-v2"),
      token: async () => a.access.token,
      signal: controller.signal,
      protocolVersion: 2,
    });
    await expect(relay.blobs!.get(blobId)).rejects.toThrow();
    expect(await new Response(await assets.read(expected)).text()).toBe(text);
    release.resolve();
    await a.reopen();
    const reopened = a.records.forAssets(a.owner);
    expect(await reopened.getTransfer("cancel-upload")).toMatchObject({ status: "cancelled", expected });
    await expect(reopened.stage({ operationId: "cancel-upload", source })).rejects.toThrow("cancelled");
    const link = await a.records.connectSpace({
      projectId: a.owner.projectId,
      syncSpace: f.space,
      origin: f.server.url.origin,
      access: async () => a.access,
      compact: false,
    });
    const reference = await reopened.stage({ operationId: "fresh-operation", source });
    expect(await reopened.cancel("fresh-operation")).toMatchObject({ status: "complete", asset: reference });
    await a.records.forOwner(a.owner).commit({
      operationId: "admit-preserved-bytes",
      edits: [{ id: "file", kind: "attachment", replace: { file: { $asset: reference } } }],
    });
    await link.synchronize();
    const peer = await b.records.connectSpace({
      projectId: b.owner.projectId,
      syncSpace: f.space,
      origin: f.server.url.origin,
      access: async () => b.access,
      compact: false,
    });
    await peer.synchronize();
    expect(await new Response(await b.records.forAssets(b.owner).read(reference)).text()).toBe(text);
  } finally {
    release.resolve();
    await Promise.all([a.close(), b.close()]);
    controller.abort();
    await live.done;
    await proxy.stop(true);
    await f.close();
  }
});
