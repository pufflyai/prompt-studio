import { expect, test } from "bun:test";
import { createSyncSpace, openState, sealUpdate } from "pstdio-sync/encryption";
import { createDocumentRelay } from "pstdio-sync/relay";
import * as Y from "yjs";
import { documentPeer } from "../../features/extensions/publication/document-peer.fixture";
import { retireFolderCopies } from "./folder-copy-retirement";

test("a project's old Cloud folder copy catalog is emptied on the relay", async () => {
  const peer = documentPeer();
  const controller = new AbortController();
  try {
    const projectId = crypto.randomUUID();
    const space = await createSyncSpace({
      projectId,
      spaceOwner: "alice",
      keys: [{ generation: 1, secret: "B".repeat(43) }],
    });
    // The name pstdio 0.47 to 0.50 used for the catalog.
    const documentId = await space.documentId(JSON.stringify(["pstdio.folder-recovery", "catalog-v1"]));
    const relay = createDocumentRelay({
      origin: peer.origin,
      space,
      documentId,
      token: async () => "laptop",
      signal: controller.signal,
    });
    const catalog = new Y.Doc();
    catalog.getMap("sources").set('["laptop","source"]', { deviceId: "laptop", sourceId: "source" });
    await relay.update(await sealUpdate(space, documentId, Y.encodeStateAsUpdate(catalog), []));

    await retireFolderCopies({
      config: {
        accountId: "alice",
        workbenchId: projectId,
        environmentId: "laptop",
        managerOrigin: peer.origin,
        relayOrigin: peer.origin,
        renewalGrant: "grant",
      },
      access: async () => ({ token: "laptop", expiresAt: new Date(Date.now() + 60_000).toISOString() }),
      signal: controller.signal,
    }).done;

    const { state, lastSequence } = await relay.read(Number.MAX_SAFE_INTEGER);
    expect(state?.through).toBe(lastSequence);
    const retired = new Y.Doc();
    Y.applyUpdate(retired, await openState(space, documentId, state!, await relay.state(state!)));
    expect(retired.getMap("sources").size).toBe(0);
  } finally {
    controller.abort();
    peer.close();
  }
});
