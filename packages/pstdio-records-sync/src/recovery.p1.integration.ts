import { afterAll, beforeAll, expect, test } from "bun:test";
import { readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { Client } from "pg";
import { sealUpdate } from "pstdio-sync/encryption";
import { createDocumentRelay } from "pstdio-sync/relay";
import { syncPath, syncProtocolHeader } from "pstdio-sync-contracts";
import { openCluster, recordsFixture, until } from "./relay.fixture";
import { encode } from "./wire";

const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());

test("twenty thousand edits over five hundred records bound relay metadata history", async () => {
  const cluster = await openCluster(fixture, 2);
  const started = performance.now();
  const observe = async (label: string, readCurrentPages = false) => {
    const database = new Client({ connectionString: fixture.relayDatabaseUrl });
    try {
      const localAllocatedBytesAfterCheckpoint = cluster.devices.map(({ replica }) => {
        replica.store.checkpoint();
        const directory = dirname(replica.store.path);
        return readdirSync(directory).reduce((bytes, name) => bytes + statSync(join(directory, name)).blocks * 512, 0);
      });
      await database.connect();
      const project = await database.query<{ projectKey: string }>(
        'SELECT "projectKey" FROM relay_sync_projects WHERE "accountId" = $1',
        [cluster.context.scope.accountId],
      );
      const projectKey = project.rows[0]!.projectKey;
      const documentId = await cluster.space.documentId("records-v2");
      const blobs = await database.query<{ objects: number; bytes: string }>(
        'SELECT count(*)::int AS objects, coalesce(sum("byteLength"), 0)::text AS bytes FROM relay_sync_blobs WHERE "projectKey" = $1',
        [projectKey],
      );
      const current = await database.query<{ stateId: string; blobIds: string[] }>(
        'SELECT s."stateId", s."blobIds" FROM relay_sync_documents d JOIN relay_sync_states s ON s."projectKey" = d."projectKey" AND s."documentId" = d."documentId" AND s."stateId" = d."stateId" WHERE d."projectKey" = $1 AND d."documentId" = $2',
        [projectKey, documentId],
      );
      const state = current.rows[0]!;
      const actual = readCurrentPages
        ? { currentPageObjectsRead: 0, currentPageBytesRead: 0, currentStateBytesRead: 0 }
        : undefined;
      if (actual) {
        const address = { projectKey, spaceOwner: null, documentId };
        const payload = await cluster.context.sync.documents.readState(address, state.stateId);
        actual.currentStateBytesRead = (await new Response(payload!.body).arrayBuffer()).byteLength;
        for (const blobId of state.blobIds) {
          const page = await cluster.context.sync.blobs.read({ projectKey, spaceOwner: null, blobId }, 0);
          actual.currentPageBytesRead += (await new Response(page.body).arrayBuffer()).byteLength;
          actual.currentPageObjectsRead++;
        }
      }
      console.info(
        JSON.stringify({
          recordsHistoryObservation: label,
          elapsedMs: performance.now() - started,
          gracePeriodMs: cluster.context.limits.gracePeriodMs,
          localAllocatedBytesAfterCheckpoint,
          recordedRetainedBlobObjects: blobs.rows[0]!.objects,
          recordedRetainedBlobBytes: Number(blobs.rows[0]!.bytes),
          currentStatePageReferences: state.blobIds.length,
          ...actual,
        }),
      );
    } catch (error) {
      console.info(
        JSON.stringify({
          recordsHistoryObservation: label,
          observationError: error instanceof Error ? error.message : String(error),
        }),
      );
    } finally {
      await database.end();
    }
  };
  try {
    for (let round = 0; round < 20; round++) {
      for (let index = 0; index < 1000; index++)
        cluster.devices[0]!.replica.save([
          { id: `item-${index % 500}`, kind: "test/ticket", set: { "/value": round * 1000 + index } },
        ]);
      await cluster.settle();
      expect(await cluster.devices[0]!.link.buildLatestState()).toBe(true);
      if (round === 0) await observe("after-1000-edits");
    }
    const history = await cluster.relayHistory();
    expect(history.states).toBeLessThanOrEqual(2);
    expect(history.updates).toBeLessThanOrEqual(1000);
    for (let index = 0; index < 500; index++)
      expect(cluster.devices[1]!.replica.store.get(`item-${index}`)?.val.value).toBe(19500 + index);
    await observe("after-20000-edits-before-sweep");
    // Keep the production grace period: old page blobs are still protected at real current time.
    await cluster.context.sync.cleanup();
    await observe("after-20000-edits-production-grace-sweep", true);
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
