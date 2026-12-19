import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { createSyncSpace, sealUpdate } from "pstdio-sync/encryption";
import { createDocumentRelay, DocumentBlobsMissing } from "pstdio-sync/relay";
import type { Asset } from "pstdio-sync-contracts";
import { assetRelayFixture } from "./asset-relay.fixture";
import { rawAssetFixture } from "./raw-assets.fixture";

setDefaultTimeout(60_000);
const fixture = assetRelayFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());
const asset = (text: string): Asset => ({
  sha256: createHash("sha256").update(text).digest("hex"),
  byteLength: Buffer.byteLength(text),
  mediaType: "text/plain",
});
const stream = (text: string) => new Blob([text]).stream();
const byteFile = async (directory: string, expected: Asset): Promise<string | undefined> => {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      const found = await byteFile(path, expected);
      if (found) return found;
    } else if (entry.name === Buffer.from(expected.sha256).toString("base64url")) return path;
  }
};

test("a collected relay blob remaps from retained plaintext after restart without reviving its old confirmation", async () => {
  const f = await fixture.setup();
  try {
    const expected = asset("retained plaintext survives relay collection");
    const use = { ownerId: "example.files", asset: expected };
    const sender = f.provider(f.a);
    await f.a.raw.receive(expected, async () => stream("retained plaintext survives relay collection"));
    const [old] = await sender.prepare([use], "resume", AbortSignal.timeout(30_000));
    const documentId = await f.space.documentId("records-v2");
    const relay = createDocumentRelay({
      origin: f.server.url.origin,
      space: f.space,
      documentId,
      token: async () => f.context.token,
      signal: AbortSignal.timeout(30_000),
      protocolVersion: 2,
    });
    const day = 86_400_000;
    await f.context.sync.cleanup(new Date(Date.now() + 8 * day));
    await f.context.sync.cleanup(new Date(Date.now() + 16 * day));
    await expect(relay.blobs!.get(old!.blobId)).rejects.toThrow();
    let missing: DocumentBlobsMissing | undefined;
    try {
      await relay.update(await sealUpdate(f.space, documentId, new Uint8Array([0]), [old!.blobId]));
    } catch (error) {
      if (!(error instanceof DocumentBlobsMissing)) throw error;
      missing = error;
    }
    expect(missing?.blobIds).toEqual([old!.blobId]);
    await sender.missing(missing!.blobIds);
    await rm((await byteFile(join(f.a.root, "asset-bytes"), old!.encrypted))!);
    await sender.close();
    await f.a.reopen();
    const [fresh] = await f.provider(f.a).prepare([use], "resume", AbortSignal.timeout(30_000));
    expect(fresh!.blobId).not.toBe(old!.blobId);
    await f.a.references.hold([old!]);
    expect(await f.a.references.get(use.ownerId, expected)).toEqual(fresh!);
    await f.provider(f.b).ingest([use], [fresh!], AbortSignal.timeout(30_000));
    expect(await new Response(await f.b.raw.read(expected)).text()).toBe(
      "retained plaintext survives relay collection",
    );
  } finally {
    await f.close();
  }
});

test("rotated bindings read retained generations while absent keys and another realm expose no plaintext", async () => {
  const f = await fixture.setup(true);
  const wrongRealm = await rawAssetFixture(f.a.input.owner);
  try {
    const expected = asset("generation one private bytes");
    const use = { ownerId: "example.files", asset: expected };
    await f.a.raw.receive(expected, async () => stream("generation one private bytes"));
    const [reference] = await f.provider(f.a).prepare([use], "resume", AbortSignal.timeout(30_000));
    const newKey = {
      generation: 2,
      secret: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url"),
    };
    const withKeys = (keys: typeof f.keys, spaceOwner = f.space.spaceOwner) =>
      createSyncSpace({ projectId: f.space.projectId, spaceOwner, keys });
    const missingGeneration = await withKeys([newKey]);
    await expect(
      f.provider(f.b, f.server.url.origin, missingGeneration).ingest([use], [reference!], AbortSignal.timeout(30_000)),
    ).rejects.toMatchObject({ name: "UnreadableSyncData" });
    await expect(f.b.raw.verifyComplete([expected])).rejects.toThrow("missing");
    expect(await f.b.references.get(use.ownerId, expected)).toEqual(reference!);
    const projectRealm = await withKeys(f.keys, null);
    await expect(
      f
        .provider(wrongRealm, f.server.url.origin, projectRealm)
        .ingest([use], [reference!], AbortSignal.timeout(30_000)),
    ).rejects.toThrow();
    await expect(wrongRealm.raw.verifyComplete([expected])).rejects.toThrow("missing");
    const rotated = await withKeys([...f.keys, newKey]);
    await f.provider(f.b, f.server.url.origin, rotated).ingest([use], [reference!], AbortSignal.timeout(30_000));
    expect(await new Response(await f.b.raw.read(expected)).text()).toBe("generation one private bytes");
    const latest = asset("generation two private bytes");
    await f.a.raw.receive(latest, async () => stream("generation two private bytes"));
    const [current] = await f
      .provider(f.a, f.server.url.origin, rotated)
      .prepare([{ ...use, asset: latest }], "resume", AbortSignal.timeout(30_000));
    await expect(
      f.provider(wrongRealm).ingest([{ ...use, asset: latest }], [current!], AbortSignal.timeout(30_000)),
    ).rejects.toMatchObject({ name: "UnreadableSyncData" });
    await f
      .provider(f.b, f.server.url.origin, rotated)
      .ingest([{ ...use, asset: latest }], [current!], AbortSignal.timeout(30_000));
    expect(await new Response(await f.b.raw.read(latest)).text()).toBe("generation two private bytes");
  } finally {
    await wrongRealm.close();
    await f.close();
  }
});

test("closing a binding aborts and drains its stalled upload and queued work before refusing new operations", async () => {
  const f = await fixture.setup();
  const reached = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const proxy = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(input) {
      if (input.method === "PUT") {
        await input.arrayBuffer();
        reached.resolve();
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
  try {
    const expected = asset("binding lifetime bytes");
    const use = { ownerId: "example.files", asset: expected };
    await f.a.raw.receive(expected, async () => stream("binding lifetime bytes"));
    const provider = f.provider(f.a, proxy.url.origin);
    const active = provider.prepare([use], "resend", AbortSignal.timeout(30_000));
    const queued = provider.prepare([use], "resend", AbortSignal.timeout(30_000));
    const settled = Promise.allSettled([active, queued]);
    await reached.promise;
    await provider.close();
    for (const result of await settled) {
      expect(result.status).toBe("rejected");
      if (result.status === "rejected") expect(result.reason.name).toBe("AbortError");
    }
    const reference = await f.a.references.get(use.ownerId, expected);
    expect(await f.a.references.held([reference!])).toEqual(new Set());
    await expect(provider.ensureLocal(use.ownerId, [expected])).rejects.toThrow("closed");
    release.resolve();
    await f.a.reopen();
    expect(await new Response(await f.a.raw.read(expected)).text()).toBe("binding lifetime bytes");
  } finally {
    release.resolve();
    await proxy.stop(true);
    await f.close();
  }
});
