import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "pg";
import { openStore, Replica, type Schema } from "pstdio-records";
import { createTransportFixture, startRelay } from "pstdio-relay/testing";
import { createSyncSpace } from "pstdio-sync/encryption";
import { RelayTransport } from "./relay-transport";

export const schema = {
  "test/ticket": { indexes: [["status", "position"], ["position"]], text: ["/body"], refs: "links" },
};
export const until = async (condition: () => boolean, label = "replicas to converge") => {
  const deadline = Date.now() + 30_000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${label}`);
    await Bun.sleep(10);
  }
};

export const recordsFixture = createTransportFixture;
export const openCluster = async (fixture: ReturnType<typeof recordsFixture>, count = 3, kinds: Schema = schema) => {
  const context = await fixture.context({ accessLifetimeSeconds: 300 });
  const server = startRelay({ hostname: "127.0.0.1", port: 0 }, context);
  const directory = await mkdtemp(join(tmpdir(), "records-relay-"));
  const space = await createSyncSpace({
    projectId: context.scope.workbenchId,
    spaceOwner: null,
    keys: [{ generation: 1, secret: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url") }],
  });
  const devices: { replica: Replica; link: RelayTransport }[] = [];
  const errors: unknown[] = [];
  const close = async () => {
    await Promise.all(devices.map((device) => device.link.disconnect()));
    for (const device of devices) device.replica.store.close();
    await server.stop(true);
    await context.close();
    await rm(directory, { recursive: true, force: true });
  };
  const add = async (connect = true) => {
    const id = crypto.randomUUID();
    const device = await context.manager.registerDevice({
      accountId: context.scope.accountId,
      deviceId: id,
      name: "Records test device",
      platform: "linux",
    });
    const access = await context.issue(device.token);
    const store = openStore({ dir: join(directory, id), schema: kinds });
    const replica = new Replica({ store, device: id, schema: kinds, foldThreshold: 100 });
    const link = new RelayTransport(replica, {
      origin: server.url.origin,
      space,
      access: async () => access,
      compact: false,
      onError: (error) => errors.push(error),
    });
    const entry = { replica, link };
    devices.push(entry);
    if (connect) await link.connect();
    return entry;
  };
  try {
    for (let index = 0; index < count; index++) await add();
  } catch (error) {
    await close();
    throw error;
  }
  const settle = async () => {
    await Promise.all(devices.map((device) => device.link.synchronize()));
    await until(
      () =>
        devices.every(({ replica }) => replica.online && replica.pendingCount() === 0) &&
        new Set(devices.map(({ replica }) => replica.meta().appliedSeq)).size === 1,
    );
  };
  const wipeDocuments = async () => {
    const database = new Client({ connectionString: fixture.relayDatabaseUrl });
    try {
      await database.connect();
      await database.query("BEGIN");
      // These tables intentionally have no document foreign key: complete relay loss removes
      // the update dedupe and latest-state metadata as well as each document's head.
      await database.query("DELETE FROM relay_sync_updates");
      await database.query("DELETE FROM relay_sync_states");
      await database.query("DELETE FROM relay_sync_documents");
      await database.query("COMMIT");
    } finally {
      await database.end();
    }
  };
  const restart = async (index: number) => {
    const device = devices[index]!;
    const options = device.link.options;
    const path = device.replica.store.path;
    const id = device.replica.device;
    await device.link.disconnect();
    device.replica.store.close();
    const store = openStore({ path, schema: kinds });
    device.replica = new Replica({ store, device: id, schema: kinds, foldThreshold: 100 });
    device.link = new RelayTransport(device.replica, options);
    await device.link.connect();
  };
  const relayHistory = async () => {
    const database = new Client({ connectionString: fixture.relayDatabaseUrl });
    const id = await space.documentId("records-v2");
    try {
      await database.connect();
      const states = await database.query(
        'SELECT count(*)::int AS count FROM relay_sync_states WHERE "documentId" = $1',
        [id],
      );
      const updates = await database.query(
        'SELECT count(*)::int AS count FROM relay_sync_updates WHERE "documentId" = $1',
        [id],
      );
      return { states: states.rows[0].count as number, updates: updates.rows[0].count as number };
    } finally {
      await database.end();
    }
  };
  return { devices, errors, close, settle, add, context, server, space, wipeDocuments, restart, relayHistory };
};
