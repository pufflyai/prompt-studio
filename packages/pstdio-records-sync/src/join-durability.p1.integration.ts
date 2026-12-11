import { Database } from "bun:sqlite";
import { afterAll, beforeAll, expect, test } from "bun:test";
import { openStore } from "pstdio-records";
import { openCluster, recordsFixture, until } from "./relay.fixture";

const fixture = recordsFixture();
beforeAll(() => fixture.initialize());
afterAll(() => fixture.close());
const version = (reader: Database) =>
  reader.query<{ data_version: number }, []>("PRAGMA data_version").get()!.data_version;

test("the first relay join becomes durable and survives a records store reopen", async () => {
  const cluster = await openCluster(fixture, 0);
  const device = await cluster.add(false);
  const store = device.replica.store;
  const reader = new Database(store.path, { readonly: true });
  try {
    expect(device.replica.meta().joined).toBe(false);
    const before = version(reader);
    await device.link.connect();
    await until(() => device.replica.online && device.replica.meta().joined);
    await store.durable();
    expect(version(reader)).not.toBe(before);
    await device.link.disconnect();
    store.close();
    const reopened = openStore({ path: store.path, schema: store.schema });
    try {
      expect(reopened.meta().joined).toBe(true);
    } finally {
      reopened.close();
    }
    expect(cluster.errors).toEqual([]);
  } finally {
    reader.close();
    await cluster.close();
  }
});

test("catching up an already joined replica reads the relay without rewriting its records file", async () => {
  const cluster = await openCluster(fixture, 1);
  const device = cluster.devices[0]!;
  const store = device.replica.store;
  const reader = new Database(store.path, { readonly: true });
  const fetch = globalThis.fetch;
  let reads = 0;
  globalThis.fetch = ((input, init) => {
    const address = input instanceof Request ? input.url : String(input);
    if (/\/documents\/[^/]+\/read$/.test(address)) reads++;
    return fetch(input, init);
  }) as typeof fetch;
  try {
    await cluster.settle();
    const before = version(reader);
    reads = 0;
    await device.link.synchronize();
    await store.durable();
    expect(reads).toBeGreaterThan(0);
    expect(device.replica.meta().joined).toBe(true);
    expect(version(reader)).toBe(before);
    expect(cluster.errors).toEqual([]);
  } finally {
    globalThis.fetch = fetch;
    reader.close();
    await cluster.close();
  }
});
