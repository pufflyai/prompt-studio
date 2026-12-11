import { afterAll, beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { createHash } from "node:crypto";
import { createDocumentRelay } from "pstdio-sync/relay";
import type { Asset } from "pstdio-sync-contracts";
import { assetRelayFixture } from "./asset-relay.fixture";

setDefaultTimeout(60_000);
const fixture = assetRelayFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());
const hash = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const asset = (text: string, mediaType = "text/plain"): Asset => ({
  sha256: hash(text),
  byteLength: Buffer.byteLength(text),
  mediaType,
});
const stream = (text: string) => new Blob([text]).stream();

test("real relay asset descriptors preserve cold-device project/private, owner and media identities", async () => {
  for (const privateSpace of [false, true]) {
    const f = await fixture.setup(privateSpace);
    try {
      const expected = asset("actual immutable file");
      const sender = f.provider(f.a);
      const receiver = f.provider(f.b);
      await f.a.raw.receive(expected, async () => stream("actual immutable file"));
      const [reference] = await sender.prepare(
        [{ ownerId: "example.files", asset: expected }],
        "resume",
        AbortSignal.timeout(30_000),
      );
      expect(reference!.asset).toEqual(expected);
      await receiver.ingest([{ ownerId: "example.files", asset: expected }], [reference!], AbortSignal.timeout(30_000));
      expect(await new Response(await f.b.raw.read(expected)).text()).toBe("actual immutable file");
      expect(await f.b.references.get("example.files", expected)).toEqual(reference);
      await expect(sender.ensureUploaded("other.files", [expected])).rejects.toThrow("missing");
      const other = f.a.rawFor("other.files");
      await other.receive(expected, async () => stream("actual immutable file"));
      const [otherRef] = await sender.prepare(
        [{ ownerId: "other.files", asset: expected }],
        "resume",
        AbortSignal.timeout(30_000),
      );
      expect(otherRef!.blobId).not.toBe(reference!.blobId);
      const alternate = { ...expected, mediaType: "text/markdown" };
      const [alternateRef] = await sender.prepare(
        [{ ownerId: "example.files", asset: alternate }],
        "resume",
        AbortSignal.timeout(30_000),
      );
      expect(alternateRef!.asset).toEqual(alternate);
      expect(alternateRef!.blobId).not.toBe(reference!.blobId);
      await expect(
        receiver.ingest([{ ownerId: "other.files", asset: expected }], [reference!], AbortSignal.timeout(30_000)),
      ).rejects.toThrow();
    } finally {
      await f.close();
    }
  }
});

test("an aborted first relay upload reuses its durable random ciphertext mapping after restart", async () => {
  const f = await fixture.setup();
  const started = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  const request = new AbortController();
  const proxy = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(input) {
      const url = new URL(input.url);
      if (input.method === "PUT") {
        await input.arrayBuffer();
        started.resolve();
        await released.promise;
        return new Response("interrupted before relay byte upload", { status: 502 });
      }
      return fetch(`${f.server.url.origin}${url.pathname}${url.search}`, {
        method: input.method,
        headers: input.headers,
        body: input.body,
      });
    },
  });
  try {
    const expected = asset("retry exact ciphertext");
    await f.a.raw.receive(expected, async () => stream("retry exact ciphertext"));
    const first = f.provider(f.a, proxy.url.origin);
    const uploading = first.prepare([{ ownerId: "example.files", asset: expected }], "resume", request.signal);
    await started.promise;
    request.abort();
    await expect(uploading).rejects.toMatchObject({ name: "AbortError" });
    released.resolve();
    await first.close();
    const prior = await f.a.references.get("example.files", expected);
    expect(prior).toBeDefined();
    await f.a.reopen();
    const next = f.provider(f.a);
    const [reference] = await next.prepare(
      [{ ownerId: "example.files", asset: expected }],
      "resume",
      AbortSignal.timeout(30_000),
    );
    expect(reference).toEqual(prior!);
    const relay = createDocumentRelay({
      origin: f.server.url.origin,
      space: f.space,
      documentId: await f.space.documentId("records-v2"),
      token: async () => f.context.token,
      signal: AbortSignal.timeout(30_000),
      protocolVersion: 2,
    });
    expect(hash(await relay.blobs!.get(reference!.blobId))).toBe(reference!.encrypted.sha256);
  } finally {
    request.abort();
    released.resolve();
    await proxy.stop(true);
    await f.close();
  }
});
