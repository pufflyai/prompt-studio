import { afterAll, beforeAll, expect, test } from "bun:test";
import type { ReadResult } from "pstdio-sync-contracts";
import { defaultRelayLimits, type RelayLimits } from "../limits";
import { connectRelay } from "./database";
import { createDocumentReads } from "./document-reads";
import { createPayloadObjects } from "./payloads";
import { retireLegacyDocuments } from "./retire-legacy-documents";
import { createSyncFixture, encode, randomId } from "./sync-fixture";

const fixture = createSyncFixture();
const connections: ReturnType<typeof connectRelay>[] = [];
beforeAll(() => fixture.initialize());
afterAll(async () => {
  await Promise.all(connections.map((connection) => connection.close()));
  await fixture.close();
});

const document = () => ({ projectKey: randomId("project"), spaceOwner: null, documentId: randomId("doc") });
const device = { accountId: randomId("account"), deviceId: randomId("device") };
const update = () => ({
  updateId: randomId("update"),
  payload: encode(crypto.getRandomValues(new Uint8Array(64))),
  blobIds: [],
});

/** Appends `count` updates, ten at a time. */
const appendUpdates = async (
  sync: ReturnType<typeof fixture.open>["sync"],
  address: ReturnType<typeof document>,
  count: number,
) => {
  for (let start = 0; start < count; start += 10)
    await Promise.all(
      Array.from({ length: Math.min(10, count - start) }, () => sync.documents.appendUpdate(address, device, update())),
    );
};

/** Relay reads over the fixture's storage whose object fetches are counted and can be slowed down. */
const openReads = (limits: Partial<RelayLimits>, delayMs = 0) => {
  const connection = connectRelay(fixture.databaseUrl);
  connections.push(connection);
  const payloads = createPayloadObjects({ bucket: fixture.bucket, s3: fixture.s3 });
  const counted = { opened: 0 };
  const slow: typeof payloads = {
    ...payloads,
    async open(key, signal) {
      counted.opened++;
      if (delayMs) await Bun.sleep(delayMs);
      return payloads.open(key, signal);
    },
  };
  return { reads: createDocumentReads(connection, slow, { ...defaultRelayLimits, ...limits }), counted };
};

const sequences = (result: ReadResult) => (result.status === "updates" ? result.updates.map((u) => u.sequence) : null);

test("a read with a long update history returns within its time budget and pages through the rest", async () => {
  const { sync } = fixture.open();
  const address = document();
  const total = 64;
  await appendUpdates(sync, address, total);
  // Fetching every payload takes total / 8 rounds of 200 ms, 1.6 seconds; the budget is an eighth of that.
  const budget = 200;
  const { reads } = openReads({ readBudgetMs: budget }, 200);

  const started = performance.now();
  const first = await reads.read(address, 0);
  const elapsed = performance.now() - started;
  // The budget plus the fetches already running when it ran out, with room for a slow test machine.
  expect(elapsed).toBeLessThan(budget + 800);
  expect(first).toMatchObject({ status: "updates", lastSequence: total, more: true });
  const received = sequences(first)!;
  expect(received.length).toBeGreaterThan(0);
  expect(received.length).toBeLessThan(total);

  let page = first;
  while (page.status === "updates" && page.more) {
    page = await reads.read(address, received.at(-1)!);
    received.push(...sequences(page)!);
  }
  expect(received).toEqual(Array.from({ length: total }, (_, index) => index + 1));
}, 30_000);

test("a read that runs out of budget still returns its first update", async () => {
  const { sync } = fixture.open();
  const address = document();
  await appendUpdates(sync, address, 8);
  const { reads, counted } = openReads({ readBudgetMs: 0 });
  const page = await reads.read(address, 2);
  expect(page).toMatchObject({ status: "updates", lastSequence: 8, more: true });
  expect(sequences(page)).toEqual([3]);
  expect(counted.opened).toBe(1);
}, 30_000);

test("an expired document cannot be mistaken for an empty stream on bridge restart", async () => {
  const { sync } = fixture.open();
  const address = document();
  await appendUpdates(sync, address, 7);
  const control = connectRelay(fixture.databaseUrl);
  connections.push(control);
  const heads = () => sync.cutover(address.projectKey, device.accountId, device.accountId);
  const initial = await heads();
  expect(await sync.documents.read(address, 0)).toMatchObject({ lastSequence: 7 });
  await retireLegacyDocuments(control, new Date(Date.now() + 31 * 86400000));
  expect(await heads()).toEqual(initial);
  const restarted = fixture.open().sync;
  await expect(restarted.documents.read(address, 0)).rejects.toMatchObject({ status: 410 });
  await expect(restarted.documents.read({ ...address, spaceOwner: "other" }, 0)).rejects.toMatchObject({ status: 404 });
  expect(await restarted.documents.read({ ...address, documentId: randomId("new") }, 0)).toMatchObject({
    lastSequence: 0,
  });
});
