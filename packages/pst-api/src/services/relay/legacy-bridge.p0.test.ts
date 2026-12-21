import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDocumentRelay, ProjectUpgradedError } from "pst-sync/relay";
import { createLegacyBridge } from "./legacy-bridge";

test("a refusal freezes sibling writers across restarts but keeps verified private heads separate", async () => {
  const root = await mkdtemp(join(tmpdir(), "legacy-bridge-"));
  let requests = 0;
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch() {
      requests++;
      return Response.json({ error: "project-upgraded" }, { status: 426 });
    },
  });
  try {
    const config = {
      relayOrigin: server.url.origin,
      managerOrigin: "https://accounts.example",
      accountId: "team",
      workbenchId: "p",
    };
    const open = () => createLegacyBridge(config, root);
    const writer = (spaceOwner: string | null) =>
      createDocumentRelay({
        bridge: open().document(spaceOwner, "doc_0123456789abcdef"),
        space: { projectId: "p", spaceOwner },
        documentId: "doc_0123456789abcdef",
        origin: config.relayOrigin,
        token: async () => "token",
        signal: new AbortController().signal,
      });
    const sibling = writer("user");
    const send = (relay: ReturnType<typeof writer>) =>
      relay.update({ updateId: "item_0123456789abcdef", payload: "AA==", blobIds: [] });
    await expect(send(writer(null))).rejects.toBeInstanceOf(ProjectUpgradedError);
    await expect(send(sibling)).rejects.toBeInstanceOf(ProjectUpgradedError);
    await expect(writer(null).blobs.put("blob_0123456789abcdef", new Uint8Array([0]))).rejects.toBeInstanceOf(
      ProjectUpgradedError,
    );
    expect(requests).toBe(1);
    expect(open().upgraded()).toBe(true);
    expect(createLegacyBridge({ ...config, accountId: "other" }, root).upgraded()).toBe(false);
    expect(createLegacyBridge({ ...config, workbenchId: "other" }, root).upgraded()).toBe(false);
    await open().document("user", "doc_0123456789abcdef").complete(7);
    await open().document("user", "doc_0123456789abcdef").complete(7);
    await expect(open().document("user", "doc_0123456789abcdef").complete(0)).rejects.toThrow("Frozen head changed");
    expect(await open().head("user", "doc_0123456789abcdef")).toBe(7);
    expect(await open().head(null, "doc_0123456789abcdef")).toBeUndefined();
    expect(await open().head("other", "doc_0123456789abcdef")).toBeUndefined();
  } finally {
    await server.stop(true);
    await rm(root, { recursive: true, force: true });
  }
});

test("a live checkpoint survives restart without freezing uploads or certifying a stale clone", async () => {
  const root = await mkdtemp(join(tmpdir(), "legacy-checkpoint-"));
  try {
    const open = () =>
      createLegacyBridge(
        {
          relayOrigin: "https://relay.example",
          managerOrigin: "https://accounts.example",
          accountId: "team",
          workbenchId: "p",
        },
        root,
      );
    const bridge = open();
    const check = bridge.checkpoint(null, "doc");
    const old = async () => new Uint8Array([5, 1]);
    const latest = async () => new Uint8Array([5, 2]);
    await check(7, await old());
    expect(open().upgraded()).toBe(false);
    expect(await open().head(null, "doc")).toBeUndefined();
    expect(await open().documentHead(null, "doc", old)).toBe(7);
    expect(await open().documentHead(null, "doc", latest)).toBeUndefined();
    expect(await open().documentHead("team", "doc", old)).toBeUndefined();
    await check(8, await latest());
    expect(await open().documentHead(null, "doc", old)).toBeUndefined();
    const frozen = open().document(null, "doc");
    await frozen.freeze();
    await frozen.complete(9);
    expect(await open().documentHead(null, "doc", old)).toBe(9);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
