import { expect, test } from "bun:test";
import { createSyncSpace, openState, sealUpdate } from "pstdio-sync/encryption";
import { createDocumentRelay, createLiveConnection, retireRelayDocument } from "pstdio-sync/relay";
import * as Y from "yjs";
import { documentPeer } from "../../features/extensions/publication/document-peer.fixture";
import { retireFolderCopies } from "./folder-copy-retirement";

test("a project's old Cloud folder copy catalog is emptied on the relay, retrying until its connection is ready", async () => {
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

    // The project's live channel is shared and ready, but a team pass gets no token until its lease renews.
    const live = createLiveConnection({
      origin: peer.origin,
      projectId,
      access: async () => ({ token: "laptop", expiresAt: new Date(Date.now() + 60_000).toISOString() }),
      signal: controller.signal,
    });
    let requests = 0;
    const owner = retireFolderCopies({
      config: {
        accountId: "alice",
        workbenchId: projectId,
        environmentId: "laptop",
        managerOrigin: peer.origin,
        relayOrigin: peer.origin,
        renewalGrant: "grant",
      },
      access: async () => {
        if (++requests === 1) throw new Error("Team Cloud connection is renewing");
        return { token: "laptop", expiresAt: new Date(Date.now() + 60_000).toISOString() };
      },
      live,
      signal: controller.signal,
    });
    const end = Date.now() + 20_000;
    let read = await relay.read(Number.MAX_SAFE_INTEGER);
    while (read.state?.through !== read.lastSequence && Date.now() < end) {
      await Bun.sleep(50);
      read = await relay.read(Number.MAX_SAFE_INTEGER);
    }
    owner.close();
    await owner.done;
    const { state, lastSequence } = read;
    expect(state?.through).toBe(lastSequence);
    expect(requests).toBeGreaterThan(1);
    const retired = new Y.Doc();
    Y.applyUpdate(retired, await openState(space, documentId, state!, await relay.state(state!)));
    expect(retired.getMap("sources").size).toBe(0);
    const heads: number[] = [];
    const frozen = {
      ...relay,
      bridge: {
        upgraded: () => true,
        freeze: async () => {},
        complete: async (head: number) => {
          heads.push(head);
        },
      },
    };
    expect(await retireRelayDocument({ space, documentId, relay: frozen })).toBe("retired");
    expect(heads).toEqual([lastSequence]);
  } finally {
    controller.abort();
    peer.close();
  }
});
