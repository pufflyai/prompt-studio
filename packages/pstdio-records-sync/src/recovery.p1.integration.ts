import { afterAll, beforeAll, expect, test } from "bun:test";
import { sealUpdate } from "pstdio-sync/encryption";
import { createDocumentRelay } from "pstdio-sync/relay";
import { syncPath, syncProtocolHeader } from "pstdio-sync-contracts";
import { openCluster, recordsFixture, until } from "./relay.fixture";
import { encode } from "./wire";

const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("replayed device counters after compaction cannot overwrite the device's later edit", async () => {
  const cluster = await openCluster(fixture, 2);
  const { replica, link } = cluster.devices[0]!;
  try {
    const original = replica.saveValue("ticket", "test/ticket", { title: "old" })!;
    await cluster.settle();
    replica.save([{ id: "ticket", kind: "test/ticket", set: { "/title": "new" } }]);
    await cluster.settle();
    expect(await link.buildLatestState()).toBe(true);
    const rev = replica.store.get("ticket")!.rev;
    const documentId = await cluster.space.documentId("records-v2");
    const relay = createDocumentRelay({
      origin: cluster.server.url.origin,
      space: cluster.space,
      documentId,
      token: async () => cluster.context.token,
      signal: AbortSignal.timeout(30_000),
      protocolVersion: 2,
    });
    const replay = await sealUpdate(
      cluster.space,
      documentId,
      encode({ device: replica.device, counter: 1, saves: [original] }),
      [],
    );
    expect((await relay.update(replay)).duplicate).toBe(false);
    await cluster.settle();
    for (const device of cluster.devices) {
      expect(device.replica.store.get("ticket")?.val.title).toBe("new");
      expect(device.replica.store.get("ticket")?.rev).toBe(rev);
    }
  } finally {
    await cluster.close();
  }
}, 60_000);

test("large atomic saves use referenced blobs without changing the relay update limit", async () => {
  const cluster = await openCluster(fixture, 2);
  try {
    const changes = Array.from({ length: 10 }, (_, index) => ({
      id: `large-${index}`,
      kind: "test/ticket",
      set: {
        "/content":
          Buffer.from(crypto.getRandomValues(new Uint8Array(60_000))).toString("base64") +
          Buffer.from(crypto.getRandomValues(new Uint8Array(60_000))).toString("base64"),
      },
    }));
    let torn = false;
    const stop = cluster.devices[1]!.replica.on(() => {
      const count = changes.filter((change) => !!cluster.devices[1]!.replica.store.get(change.id)).length;
      if (count !== 0 && count !== changes.length) torn = true;
    });
    cluster.devices[0]!.replica.save(changes);
    await cluster.settle();
    stop();
    expect(torn).toBe(false);
    for (const change of changes)
      expect(cluster.devices[1]!.replica.store.get(change.id)?.val.content).toBe(change.set["/content"]);
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
}, 60_000);

test("an incomplete replica cannot publish a latest state or rebuild an empty relay", async () => {
  const cluster = await openCluster(fixture, 1);
  const { replica, link } = cluster.devices[0]!;
  try {
    replica.saveValue("known", "test/ticket", { title: "complete prefix" });
    await cluster.settle();
    const documentId = await cluster.space.documentId("records-v2");
    const path = syncPath({
      kind: "document",
      projectId: cluster.space.projectId,
      spaceOwner: null,
      documentId,
      operation: "updates",
    });
    const response = await fetch(new URL(path, cluster.server.url), {
      method: "POST",
      headers: { authorization: `Bearer ${cluster.context.token}`, [syncProtocolHeader]: "2" },
      body: JSON.stringify({
        updateId: crypto.randomUUID(),
        payload: Buffer.from([1, 2, 3]).toString("base64"),
        blobIds: [],
      }),
    });
    expect(response.status).toBe(200);
    await until(() => replica.meta().quarantined.length === 1, "unreadable sequence to be quarantined");
    expect(await link.buildLatestState()).toBe(false);
    await link.disconnect();
    await cluster.wipeDocuments();
    await link.connect();
    expect(replica.online).toBe(false);
    expect(replica.store.get("known")?.val.title).toBe("complete prefix");
    expect(replica.meta().quarantined).toHaveLength(1);
  } finally {
    await cluster.close();
  }
}, 60_000);

test("a full surviving device rebuilds the relay and a returning device adopts its new epoch", async () => {
  const cluster = await openCluster(fixture, 2);
  const [a, b] = cluster.devices;
  try {
    a!.replica.saveValue("ticket", "test/ticket", { title: "survives relay loss" });
    await cluster.settle();
    await Promise.all(cluster.devices.map((device) => device.link.disconnect()));
    await cluster.wipeDocuments();
    await a!.link.connect();
    a!.replica.save([{ id: "ticket", kind: "test/ticket", set: { "/priority": 2 } }]);
    await a!.link.synchronize();
    await b!.link.connect();
    await cluster.settle();
    expect(a!.replica.meta().epoch).toBeGreaterThan(0);
    expect(b!.replica.meta().epoch).toBe(a!.replica.meta().epoch);
    expect(b!.replica.store.get("ticket")?.val).toEqual({ title: "survives relay loss", priority: 2 });
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
}, 60_000);
