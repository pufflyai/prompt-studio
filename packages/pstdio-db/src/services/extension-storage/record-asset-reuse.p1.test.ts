import { afterEach, expect, test } from "bun:test";
import { createSyncSpace } from "pstdio-sync/encryption";
import { createRecordStreamSync } from "pstdio-sync/relay";
import { createDb } from "../../db/connection.pglite";
import { projects } from "../../db/schemas.pg";
import { createDocumentStorageDBService } from "./document-storage";
import { createAssets, createRelay } from "./record-stream-relay.fixture";

const cleanup: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const projectId = crypto.randomUUID();
const owner = { workbenchId: projectId, extensionId: "ext.reports" };
const space = await createSyncSpace({ projectId, spaceOwner: null, keys: [{ generation: 1, secret: "A".repeat(43) }] });
const documentId = await space.documentId(JSON.stringify([owner.extensionId, "record-stream"]));

const file = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  const hash = new Bun.CryptoHasher("sha256").update(bytes).digest("hex");
  return { bytes, asset: { sha256: hash, byteLength: bytes.length, mediaType: "text/markdown" } };
};

/** Records every blob upload so a test can tell a file sent twice from one encrypted under a new ID. */
const device = async (
  fixture: ReturnType<typeof createRelay>,
  options: { limits?: { bytes: number; updates: number } } = {},
) => {
  const { db, close } = await createDb({ path: ":memory:" });
  cleanup.push(close);
  const timestamp = new Date().toISOString();
  await db
    .insert(projects)
    .values({ id: projectId, name: "Reports", shorthand: "R", created_at: timestamp, updated_at: timestamp });
  const service = createDocumentStorageDBService(db);
  const assets = createAssets();
  const puts: string[] = [];
  let failAfter: number | undefined;
  const relay = {
    ...fixture.relay,
    blobs: {
      ...fixture.relay.blobs,
      put: async (blobId: string, bytes: Uint8Array) => {
        if (failAfter !== undefined && puts.length >= failAfter) throw new Error("Network unavailable");
        puts.push(blobId);
        return fixture.relay.blobs.put(blobId, bytes);
      },
    },
  };
  const start = (limits = options.limits) =>
    createRecordStreamSync({
      space,
      documentId,
      relay,
      store: service.documents.recordStream(owner),
      assets: assets.store,
      limits,
      quarantine: async () => {},
    });
  const records = service.open({ owner, assets: assets.store }).records;
  return {
    records,
    assets,
    puts,
    sync: start(),
    restart: start,
    /** The connection drops after this many more blob uploads. */
    interruptAfter: (count: number | undefined) => {
      failAfter = count === undefined ? undefined : puts.length + count;
    },
  };
};

const seedReports = async (holder: Awaited<ReturnType<typeof device>>, count: number) => {
  const files = Array.from({ length: count }, (_, index) => file(`report ${index}`));
  for (const { bytes, asset } of files) holder.assets.files.set(asset.sha256, bytes);
  await holder.records.commit({
    operationId: "reports",
    edits: files.map(({ asset }, index) => ({ recordId: `report-${index}`, replace: { title: `R${index}` }, asset })),
  });
  return files;
};

test("a founding upload that was interrupted resumes without sending finished files again", async () => {
  const fixture = createRelay();
  const first = await device(fixture);
  const files = await seedReports(first, 6);
  first.interruptAfter(4);
  await expect(first.sync.synchronize()).rejects.toThrow("Network unavailable");
  const uploaded = [...first.puts];
  expect(uploaded).toHaveLength(4);

  first.interruptAfter(undefined);
  await first.restart().synchronize();
  expect(fixture.latest()).not.toBeNull();
  // The relay already holds the first four files; the retry neither sends nor re-encrypts them.
  expect(first.puts.slice(uploaded.length).filter((id) => uploaded.includes(id))).toEqual([]);
  expect(new Set(first.puts).size).toBe(first.puts.length);
  const fileBlobs = fixture.latest()!.blobIds;
  for (const id of uploaded) expect(fileBlobs).toContain(id);

  const second = await device(fixture);
  await second.sync.synchronize();
  for (const { bytes, asset } of files) expect(second.assets.files.get(asset.sha256)).toEqual(bytes);
});

test("a device that already holds a file keeps the relay's copy instead of encrypting it again", async () => {
  const fixture = createRelay();
  const first = await device(fixture);
  const [report] = await seedReports(first, 1);
  await first.sync.synchronize();
  // A founding uploads its files before its record chunk.
  const relayCopy = first.puts[0]!;

  // The second device kept the same file locally, for example from before its owner was reset.
  const second = await device(fixture, { limits: { bytes: 1_048_576, updates: 0 } });
  second.assets.files.set(report!.asset.sha256, report!.bytes);
  await second.sync.synchronize();
  await second.records.commit({ operationId: "other", edits: [{ recordId: "other", replace: { title: "x" } }] });
  await second.sync.synchronize();
  const compaction = fixture.latest()!;
  expect(compaction.through).toBeGreaterThan(0);
  // The compaction lists the report's file under the blob the relay already holds.
  expect(compaction.blobIds).toContain(relayCopy);
  // Its only upload is its own record chunk; the file was not encrypted again.
  expect(second.puts).toHaveLength(1);
  expect(compaction.blobIds).toContain(second.puts[0]);
});

test("a file whose blob the relay retired before an interrupted founding resumed is uploaded again", async () => {
  const fixture = createRelay();
  const first = await device(fixture);
  const files = await seedReports(first, 6);
  first.interruptAfter(4);
  await expect(first.sync.synchronize()).rejects.toThrow("Network unavailable");
  const [retired] = first.puts;
  // The relay retires orphaned blobs after their grace period.
  fixture.retireBlob(retired!);
  first.interruptAfter(undefined);

  // The resumed founding trusts its record of finished uploads, so the relay names the missing blob.
  await expect(first.restart().synchronize()).rejects.toThrow("missing");
  expect(fixture.latest()).toBeNull();
  await first.restart().synchronize();
  expect(fixture.latest()!.blobIds).toContain(retired);

  const second = await device(fixture);
  await second.sync.synchronize();
  for (const { bytes, asset } of files) expect(second.assets.files.get(asset.sha256)).toEqual(bytes);
});
