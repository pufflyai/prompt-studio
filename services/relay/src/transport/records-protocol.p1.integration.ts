import { afterAll, beforeAll, expect, test } from "bun:test";
import { createDocumentRelay, cutoverProject, ProjectUpgradedError } from "pstdio-sync/relay";
import { syncBlobReferencesFeature, syncPath, syncProtocolHeader } from "pstdio-sync-contracts";
import { startRelay } from "../service";
import { createTransportFixture } from "./integration-fixture";

const fixture = createTransportFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("protocol 2 stores a verified flat blob in one request while v1 capabilities stay readable", async () => {
  const context = await fixture.context();
  const server = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
  const projectId = context.scope.workbenchId;
  const headers = (version: number) => ({
    authorization: `Bearer ${context.token}`,
    [syncProtocolHeader]: String(version),
  });
  const capabilities = syncPath({ kind: "capabilities", projectId });
  try {
    const v1 = await fetch(new URL(capabilities, server.url), { headers: headers(1) });
    expect(await v1.json()).toEqual({ protocolVersion: 1, features: [syncBlobReferencesFeature] });
    const v2 = await fetch(new URL(capabilities, server.url), { headers: headers(2) });
    expect(v2.status).toBe(200);
    expect(await v2.json()).toEqual({ protocolVersion: [1, 2] });

    const blobId = crypto.randomUUID();
    const bytes = new TextEncoder().encode("sealed fixture bytes");
    const sha256 = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
    const put = new URL(`/sync/projects/~${projectId}/blobs/~${blobId}`, server.url);
    const upload = () =>
      fetch(put, {
        method: "PUT",
        headers: { ...headers(2), "pstdio-sha256": sha256, "content-length": String(bytes.length) },
        body: bytes,
      });
    expect((await upload()).status).toBe(200);
    expect((await upload()).status).toBe(200);
    const read = await fetch(
      new URL(syncPath({ kind: "blob", projectId, spaceOwner: null, blobId, operation: "read" }), server.url),
      {
        method: "POST",
        headers: headers(2),
        body: JSON.stringify({ offset: 0 }),
      },
    );
    expect(read.status).toBe(200);
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(bytes);

    const damaged = await fetch(new URL(`/sync/projects/~${projectId}/blobs/~${crypto.randomUUID()}`, server.url), {
      method: "PUT",
      headers: { ...headers(2), "pstdio-sha256": "0".repeat(64), "content-length": String(bytes.length) },
      body: bytes,
    });
    expect(damaged.status).toBe(400);
    const oversize = await fetch(new URL(`/sync/projects/~${projectId}/blobs/~${crypto.randomUUID()}`, server.url), {
      method: "PUT",
      headers: { ...headers(2), "pstdio-sha256": sha256, "content-length": String(8 * 1024 * 1024 + 1) },
      body: new Uint8Array(8 * 1024 * 1024 + 1),
    });
    expect(oversize.status).toBe(413);
  } finally {
    await server.stop(true);
    await context.close();
  }
});

test("mixed protocol writes work until cutover, then v1 heads stay frozen while v2 documents advance", async () => {
  const context = await fixture.context();
  const server = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
  const projectId = context.scope.workbenchId;
  const input = {
    origin: server.url.origin,
    projectId,
    token: async () => context.token,
    signal: new AbortController().signal,
  };
  const client = (documentId: string, protocolVersion: 1 | 2, documentFormat: 1 | 2 = 1) =>
    createDocumentRelay({
      ...input,
      space: { projectId, spaceOwner: null },
      documentId,
      protocolVersion,
      documentFormat,
    });
  const update = () => ({ updateId: crypto.randomUUID(), payload: "AA==", blobIds: [] });
  const documentId = crypto.randomUUID();
  const legacy = client(documentId, 1);
  const modern = client(documentId, 2);
  try {
    await legacy.update(update());
    await modern.update(update());
    const reverseId = crypto.randomUUID();
    await client(reverseId, 2).update(update());
    await client(reverseId, 1).update(update());
    const records = client(crypto.randomUUID(), 2, 2);
    await records.update(update());
    const frozen = await cutoverProject(input);
    expect(frozen.documents).toHaveLength(2);
    for (const id of [documentId, reverseId]) {
      expect(frozen.documents).toContainEqual({ documentId: id, spaceOwner: null, lastSequence: 2 });
      expect(await client(id, 1).read(0)).toMatchObject({ lastSequence: 2 });
      await expect(client(id, 2, 2).update(update())).rejects.toThrow("400");
    }
    await expect(legacy.update(update())).rejects.toBeInstanceOf(ProjectUpgradedError);
    await expect(modern.update(update())).rejects.toBeInstanceOf(ProjectUpgradedError);
    await expect(modern.blobs.put(crypto.randomUUID(), new Uint8Array([0]))).rejects.toBeInstanceOf(
      ProjectUpgradedError,
    );
    await records.blobs.put(crypto.randomUUID(), new Uint8Array([0]));
    expect(await legacy.read(0)).toMatchObject({ lastSequence: 2 });
    expect(await records.update(update())).toMatchObject({ sequence: 2 });
    expect(await cutoverProject(input)).toEqual(frozen);
  } finally {
    await server.stop(true);
    await context.close();
  }
});
