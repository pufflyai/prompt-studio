import { Database } from "bun:sqlite";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { join } from "node:path";
import { openStore, Replica } from "pstdio-records";
import { startRelay } from "pstdio-relay/testing";
import { createSyncSpace } from "pstdio-sync/encryption";
import { createDocumentRelay } from "pstdio-sync/relay";
import { publishLatestState } from "./latest-state";
import { nativeStateFixture } from "./native-state.fixture";
import { recordsFixture } from "./relay.fixture";
import { RelayTransport } from "./relay-transport";
import { readRemote } from "./remote-reader";

const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("an actual native refound durably prepares recovery before relay CAS and its cold peer sees generic progress", async () => {
  const context = await fixture.context({ accessLifetimeSeconds: 300 });
  const server = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
  const controller = new AbortController();
  let source: Awaited<ReturnType<typeof nativeStateFixture>> | undefined;
  let peerLink: RelayTransport | undefined;
  let peerStore: ReturnType<typeof openStore> | undefined;
  try {
    const device = crypto.randomUUID();
    const registration = await context.manager.registerDevice({
      accountId: context.scope.accountId,
      deviceId: device,
      name: "Native source device",
      platform: "linux",
    });
    const access = await context.issue(registration.token);
    source = await nativeStateFixture({ projectId: context.scope.workbenchId, spaceKey: "shared", device });
    await source.assign();
    source.replica.online = false;
    source.replica.orderer = null;
    const original = structuredClone(source.store.pending()[0]!);
    const originalCarrier = source.store.nativeMetadataPage("native-carrier", original.save.id)[0];
    const space = await createSyncSpace({
      projectId: context.scope.workbenchId,
      spaceOwner: null,
      keys: [{ generation: 1, secret: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url") }],
    });
    const documentId = await space.documentId("records-v2");
    const actual = createDocumentRelay({
      origin: server.url.origin,
      space,
      documentId,
      token: async () => access.token,
      signal: controller.signal,
      protocolVersion: 2,
      documentFormat: 2,
    });
    expect((await actual.read(0)).state).toBeNull();
    let preparedBeforeCas = false;
    const path = source.store.path;
    const relay = {
      ...actual,
      async replace(envelope: Parameters<typeof actual.replace>[0]) {
        const reader = new Database(path, { readonly: true });
        try {
          const row = reader
            .query<{ n: number }, []>(
              "SELECT count(*) AS n FROM staged WHERE json_extract(expected, '$.native.type') = 'native-publish-intent' AND json_extract(expected, '$.native.phase') = 'prepared'",
            )
            .get();
          preparedBeforeCas = (row?.n ?? 0) > 0;
        } finally {
          reader.close();
        }
        return actual.replace(envelope);
      },
    };
    expect(
      await publishLatestState(
        { replica: source.replica, space, documentId, relay, origin: server.url.origin, signal: controller.signal },
        null,
        true,
      ),
    ).toBe(true);
    expect(preparedBeforeCas).toBe(true);
    expect(source.store.nativeRetainedPending(original.save.id)).toEqual(original);
    expect(source.store.outcome(original.save.id)?.detail).toEqual({ status: "unconfirmed" });
    const publication = source.store.nativeMetadataInventoryPage("native-publish-intent")[0]?.value;
    expect(publication?.type === "native-publish-intent" && publication.phase).toBe("reported-won");
    const errors: unknown[] = [];
    const peerId = crypto.randomUUID();
    const peerDevice = await context.manager.registerDevice({
      accountId: context.scope.accountId,
      deviceId: peerId,
      name: "Cold ordinary peer",
      platform: "linux",
    });
    const peerAccess = await context.issue(peerDevice.token);
    peerStore = openStore({ path: join(source.root, "peer.db"), schema: source.replica.schema });
    const peer = new Replica({ store: peerStore, device: peerId, schema: peerStore.schema });
    peerLink = new RelayTransport(peer, {
      origin: server.url.origin,
      space,
      access: async () => peerAccess,
      compact: false,
      onError: (error) => errors.push(error),
    });
    await peerLink.connect();
    expect(peer.store.get(source.binding.itemId)?.val.body).toBe("abc");
    peer.save([{ id: "ordinary-progress", kind: source.binding.kind, set: { "/x": 1 } }]);
    await peerLink.synchronize();
    expect(peer.store.get("ordinary-progress")?.val.x).toBe(1);
    await readRemote({
      replica: source.replica,
      space,
      documentId,
      relay: actual,
      origin: server.url.origin,
      signal: controller.signal,
    });
    expect(source.store.get("ordinary-progress")?.val.x).toBe(1);
    const currentCarrier = source.store.nativeMetadataPage("native-carrier", original.save.id)[0];
    expect(currentCarrier?.type === "native-carrier" && currentCarrier.body).toEqual(
      originalCarrier?.type === "native-carrier" && originalCarrier.body,
    );
    expect(errors).toEqual([]);
  } finally {
    controller.abort();
    try {
      await peerLink?.disconnect();
    } finally {
      peerStore?.close();
      try {
        await source?.close();
      } finally {
        try {
          await server.stop(true);
        } finally {
          await context.close();
        }
      }
    }
  }
}, 60_000);
