import { afterAll, beforeAll, expect, test } from "bun:test";
import { statSync } from "node:fs";
import { sealUpdate } from "pst-sync/encryption";
import { createDocumentRelay } from "pst-sync/relay";
import { syncDocumentFormatHeader, syncPath, syncProtocolHeader } from "pst-sync-contracts";
import { bucketOf } from "pstdio-records";
import { openCluster, recordsFixture, until } from "./relay.fixture";
import { encode } from "./wire";

const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("twenty thousand edits over five hundred records keep local storage and the relay tail bounded", async () => {
  const cluster = await openCluster(fixture, 2, {
    "test/ticket": {
      indexes: [["status", "updatedAt"], ["assignee", "updatedAt"], ["project", "pos"], ["updatedAt"]],
      text: ["/body"],
      refs: "links",
    },
  });
  const source = cluster.devices[0]!;
  const size = () => {
    source.replica.store.checkpoint();
    return statSync(source.replica.store.path).size;
  };
  try {
    const ids = Array.from({ length: 500 }, (_, index) => `t_${index}`);
    for (let index = 0; index < 500; index += 100)
      source.replica.save(
        ids.slice(index, index + 100).map((id) => ({
          id,
          kind: "test/ticket",
          set: { "/title": id, "/status": "todo", "/updatedAt": 0 },
        })),
      );
    await cluster.settle();
    const before = size();
    let lastPublication = 0;
    let publications = 0;
    for (let index = 0; index < 20000; index++) {
      source.replica.save([
        { id: ids[index % 500]!, kind: "test/ticket", set: { "/priority": index, "/updatedAt": index } },
      ]);
      if (index % 1000 === 999) {
        await cluster.settle();
        // The reference compaction threshold counts accepted wire batches, not authored saves.
        if (source.replica.meta().appliedSeq - lastPublication >= 200 && (await source.link.buildLatestState())) {
          lastPublication = source.replica.meta().appliedSeq;
          publications++;
        }
      }
    }
    await cluster.settle();
    await Bun.sleep(300);
    const after = size();
    const history = await cluster.relayHistory();
    console.info({
      recordsReferenceHistory: {
        before,
        after,
        wireUpdates: source.replica.meta().appliedSeq,
        threshold: 200,
        publications,
        retainedUpdates: history.updates,
      },
    });
    // These are the original class-5 bounds, before any extra maintenance can mask them.
    expect(after).toBeLessThan(before * 2.5);
    expect(history.updates).toBeLessThan(400);
    for (const device of cluster.devices)
      for (let index = 0; index < 500; index++)
        expect(device.replica.store.get(ids[index]!)?.val).toMatchObject({
          priority: 19500 + index,
          updatedAt: 19500 + index,
        });
    expect(cluster.errors).toEqual([]);
    // Physical peak bytes are qualified separately by retained CI measurements at 08842244c0.
  } finally {
    await cluster.close();
  }
}, 120_000);

test("successive multi-wave publications retain only current and previous relay states", async () => {
  const cluster = await openCluster(fixture, 2);
  try {
    const ids = new Map<number, string>();
    for (let index = 0; ids.size < 17; index++) {
      const id = `publication-${index}`;
      ids.set(bucketOf(id, 256), id);
    }
    const selected = [...ids.values()];
    const source = cluster.devices[0]!;
    for (let round = 0; round < 20; round++) {
      source.replica.save(selected.map((id) => ({ id, kind: "test/ticket", set: { "/value": round } })));
      await cluster.settle();
      expect(await source.link.buildLatestState()).toBe(true);
    }
    expect(Object.keys(source.replica.meta().pages)).toHaveLength(17);
    const history = await cluster.relayHistory();
    expect(history.states).toBeLessThanOrEqual(2);
    expect(history.updates).toBeLessThanOrEqual(1);
    for (const device of cluster.devices)
      for (const id of selected) expect(device.replica.store.get(id)?.val.value).toBe(19);
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
}, 120_000);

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
      documentFormat: 2,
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
      headers: {
        authorization: `Bearer ${cluster.context.token}`,
        [syncProtocolHeader]: "2",
        [syncDocumentFormatHeader]: "2",
      },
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

test("one collaborative document survives large encrypted updates, catch-up and restart", async () => {
  const cluster = await openCluster(fixture, 2);
  try {
    const [writer, reader] = cluster.devices;
    // A single 5.12 MB document crosses both the relay update and structured commit boundaries.
    const body = Array.from({ length: 64 }, () =>
      Buffer.from(crypto.getRandomValues(new Uint8Array(60_000))).toString("base64"),
    ).join("");
    writer!.replica.saveValue("large", "test/ticket", { title: "Shared", body });
    await cluster.settle();
    expect(reader!.replica.store.get("large")?.val.body === body).toBe(true);
    expect(await writer!.link.buildLatestState()).toBe(true);
    const late = await cluster.add();
    expect(late.replica.store.get("large")?.val.body === body).toBe(true);
    late.replica.saveValue("large", "test/ticket", { title: "Shared", body: `${body}!` });
    await cluster.settle();
    await cluster.restart(1);
    expect(cluster.devices[1]!.replica.store.get("large")?.val.body === `${body}!`).toBe(true);
    expect(cluster.errors).toEqual([]);
  } finally {
    await cluster.close();
  }
}, 60_000);
