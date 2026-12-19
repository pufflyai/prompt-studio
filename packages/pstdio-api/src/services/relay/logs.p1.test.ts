import { afterEach, expect, test } from "bun:test";
import { createDb, createExtensionStorageDBService, projects } from "pstdio-db";
import { createSyncSpace } from "pstdio-sync/encryption";
import { createRelayLogs } from "./logs";
import { numberRelayFixture } from "./resource-number-sync.fixture";

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
});

test("an extension's active log follower reads encrypted changes through its registered relay transport", async () => {
  const id = crypto.randomUUID();
  const owner = { workbenchId: id, extensionId: "example.logs" };
  const space = await createSyncSpace({
    projectId: id,
    spaceOwner: null,
    keys: [{ generation: 1, secret: "A".repeat(43) }],
  });
  const relays = numberRelayFixture();
  const peer = async (readOnly = false) => {
    const { db, close } = await createDb({ path: ":memory:" });
    cleanup.push(close);
    const now = new Date().toISOString();
    await db.insert(projects).values({ id, name: "Logs", shorthand: "L", created_at: now, updated_at: now });
    const service = createExtensionStorageDBService(db);
    const controller = new AbortController();
    const subscriptions: string[] = [];
    const transport = createRelayLogs({
      owner,
      space,
      service: service.logs,
      readOnly,
      signal: controller.signal,
      relay: (documentId) => {
        return relays.relay(documentId);
      },
      subscribe: (_owner, documentId) => {
        subscriptions.push(documentId);
      },
    });
    cleanup.push(async () => {
      controller.abort();
      await transport.close();
    });
    return {
      service,
      transport,
      subscriptions,
      log: service.logs.open(owner, { name: "comments" }, "project"),
      controller,
    };
  };
  const offline = await peer(true);
  await offline.log.append("waiting", { id: "waiting" });
  await offline.transport.publish();
  expect((await offline.transport.status()).pending).toBe(true);
  const first = await peer();
  const second = await peer();
  await first.log.append("first", { id: "first" });
  await first.transport.publish();
  const iterator = second.log.follow({ signal: second.controller.signal })[Symbol.asyncIterator]();
  expect((await iterator.next()).value?.id).toBe("first");
  const next = iterator.next();
  await first.log.append("second", { id: "second" });
  await first.transport.publish();
  expect(second.transport.changed(second.subscriptions[0]!)).toBe(true);
  expect((await next).value?.id).toBe("second");
  expect(second.transport.has("another-owner-document")).toBe(false);
  second.controller.abort();
  expect((await iterator.next()).done).toBe(true);
  const device = first.service.logs.open(owner, { name: "device", writer: "device" }, "project");
  await device.append("local", { id: "local" });
  await first.transport.publish();
  await first.transport.close();
  const empty = numberRelayFixture();
  const reader = createRelayLogs({
    owner,
    space,
    service: first.service.logs,
    readOnly: true,
    signal: first.controller.signal,
    relay: (documentId) => empty.relay(documentId),
  });
  try {
    expect((await device.read()).entries.map((entry) => entry.id)).toEqual(["local"]);
    expect(await reader.status()).toMatchObject({ needsAttention: true, pending: true });
  } finally {
    await reader.close();
  }
  const heads: number[] = [];
  const frozen = createRelayLogs({
    owner,
    space,
    service: first.service.logs,
    readOnly: true,
    signal: first.controller.signal,
    relay: (id) => ({
      ...relays.relay(id),
      bridge: {
        upgraded: () => true,
        freeze: async () => {},
        complete: async (head) => {
          heads.push(head);
        },
      },
    }),
  });
  try {
    await frozen.publish(true);
    expect(heads.sort()).toEqual([1, 2]);
  } finally {
    await frozen.close();
  }
  const retained = await peer(true);
  expect((await retained.log.read()).entries.map((entry) => entry.id)).toEqual(["first", "second"]);
  const idOnRelay = retained.subscriptions[0]!;
  const missing = numberRelayFixture();
  const original = { ...relays.relay(idOnRelay) };
  Object.assign(relays.relay(idOnRelay), missing.relay(idOnRelay));
  expect((await retained.log.read()).entries.map((entry) => entry.id)).toEqual(["first", "second"]);
  expect(await retained.transport.status()).toMatchObject({ needsAttention: true, pending: true });
  expect(missing.requests(idOnRelay).writes).toBe(0);
  Object.assign(relays.relay(idOnRelay), original);
  await retained.log.read();
  expect(await retained.transport.status()).toMatchObject({ needsAttention: false, pending: false });
});
