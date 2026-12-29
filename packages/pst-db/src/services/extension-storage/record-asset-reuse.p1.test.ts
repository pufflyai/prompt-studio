import { afterEach, expect, test } from "bun:test";
import { createSyncSpace } from "pst-sync/encryption";
import { createRecordStreamSync } from "pst-sync/relay";
import { createSqliteDb as createDb } from "../../db/sqlite/open";
import { projects } from "../../db/sqlite/tables";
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
  const { db, close } = createDb({ path: ":memory:" });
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
    /** This owner's saved relay references, which the owner directory document also syncs between devices. */
    references: service.documents.recordStream(owner).references,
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

test("a late confirmation cannot replace proof for the current reference", async () => {
  const first = await device(createRelay());
  const [report] = await seedReports(first, 1);
  await first.sync.synchronize();
  const previous = (await first.references.get(report!.asset.sha256))!;
  const current = { ...previous, blobId: "replacement-blob-id-0001" };
  await first.references.set(current);
  await first.references.hold!([current]);
  // Frames for the same file can finish out of order.
  await first.references.hold!([previous]);

  expect(await first.references.held!([previous, current])).toEqual(new Set([current.blobId]));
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
  // The reference to the missing blob was dropped, so the file went up again as a new blob.
  expect(fixture.latest()!.blobIds).not.toContain(retired);

  const second = await device(fixture);
  await second.sync.synchronize();
  for (const { bytes, asset } of files) expect(second.assets.files.get(asset.sha256)).toEqual(bytes);
});

test("a save whose file blob the relay retired after an abandoned founding uploads the file again", async () => {
  const fixture = createRelay();
  const first = await device(fixture);
  const files = await seedReports(first, 2);
  first.interruptAfter(1);
  await expect(first.sync.synchronize()).rejects.toThrow("Network unavailable");
  first.interruptAfter(undefined);
  // Another device founds the stream first, so this device's finished upload is never referenced
  // and the relay retires it after the grace period.
  const founder = await device(fixture);
  await founder.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: { title: "seed" } }] });
  await founder.sync.synchronize();
  const [retired] = first.puts;
  fixture.retireBlob(retired!);

  // This device adopts the stream, then sends its saves. It recorded the retired blob as held.
  await expect(first.restart().synchronize()).rejects.toThrow("missing");
  await first.restart().synchronize();
  expect(await first.restart().status()).toMatchObject({ pending: false });

  const reader = await device(fixture);
  await reader.sync.synchronize();
  for (const { bytes, asset } of files) expect(reader.assets.files.get(asset.sha256)).toEqual(bytes);
});

test("a compaction that lists a reference the relay never received uploads the file again", async () => {
  const fixture = createRelay();
  const first = await device(fixture, { limits: { bytes: 1_048_576, updates: 0 } });
  const [report] = await seedReports(first, 1);
  await first.sync.synchronize();
  // Another device saved its own reference for the same file and then lost its upload. The owner
  // directory document brought that reference here.
  const unsent = { ...(await first.references.get(report!.asset.sha256))!, blobId: "unsent-blob-id-0001" };
  await first.references.set(unsent);

  await first.records.commit({ operationId: "other", edits: [{ recordId: "other", replace: { title: "x" } }] });
  await expect(first.sync.synchronize()).rejects.toThrow("missing");
  await first.restart().synchronize();
  expect(fixture.latest()!.blobIds).not.toContain(unsent.blobId);

  const second = await device(fixture);
  await second.sync.synchronize();
  expect(second.assets.files.get(report!.asset.sha256)).toEqual(report!.bytes);
});
