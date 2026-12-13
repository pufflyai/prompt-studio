import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createAssetTransfersDBService,
  createDb,
  createExtensionInstancesDBService,
  createExtensionStorageDBService,
  createInstalledExtensionSourcesDBService,
  createProjectsDBService,
  createSessionsDBService,
  owners,
  recovery_point_owners,
  storage_ordered_operations,
} from "pstdio-db";
import { createAssetBytesStorage } from "pstdio-storage";
import { prepareOrderedOperation } from "pstdio-sync/records";
import { createRecordAssets } from "../features/extensions/command-environment/record-assets";
import { createAssetTransferService } from "./asset-transfer-service";

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "asset-collection-roots-"));
  const connection = await createDb({ path: ":memory:" });
  const project = await createProjectsDBService(connection.db).create({ name: "Synthetic retained roots" });
  const owner = { workbenchId: project.id, extensionId: "example.assets" };
  const source = await createInstalledExtensionSourcesDBService(connection.db).register({
    install_name: "assets",
    extension_id: owner.extensionId,
    display_name: "Assets",
    source_kind: "local_path",
    source_path: root,
  });
  await createExtensionInstancesDBService(connection.db).create({
    installed_extension_id: source.id,
    scope_type: "project",
    scope_id: project.id,
  });
  const service = createAssetTransferService({
    transfers: createAssetTransfersDBService(connection.db),
    bytes: createAssetBytesStorage(root),
    now: () => Date.now() + 25 * 60 * 60_000,
  });
  const storage = createExtensionStorageDBService(connection.db);
  const { records } = await storage.open({ owner, assets: createRecordAssets(service, owner) });
  const stage = (value: string) => service.stage(owner, value, new Blob([value], { type: "text/plain" }));
  return {
    ...connection,
    owner,
    service,
    storage,
    records,
    stage,
    close: async () => {
      await connection.close();
      await rm(root, { force: true, recursive: true });
    },
  };
};

for (const state of [
  { joined: true },
  { epoch: "synthetic-cloud-epoch" },
  { state_id: "missing-checkpoint" },
  { receipt_root: new TextEncoder().encode("unreadable-receipt-root") },
]) {
  test(`collection retains versions and partials with an unverified sync root ${JSON.stringify(state)}`, async () => {
    const f = await fixture();
    try {
      const orphan = await f.stage("unreferenced version");
      await f.service.begin(f.owner, "partial", { ...orphan, sha256: "f".repeat(64) });
      await f.service.append(f.owner, "partial", 0, new Blob(["partial"]).stream());
      await f.db.update(owners).set(state);
      expect(await f.service.collect(f.owner, {})).toEqual({
        examined: 0,
        removed: 0,
        nextCursor: null,
        blocked: "unverified_sync_roots",
      });
      expect(await f.service.collect(f.owner, { cursor: "transfers:" })).toMatchObject({
        removed: 0,
        blocked: "unverified_sync_roots",
      });
      expect(await new Response(await f.service.read(f.owner, orphan)).text()).toBe("unreferenced version");
      expect(await f.service.get(f.owner, "partial")).toMatchObject({ status: "staging", uploadedByteLength: 7 });
    } finally {
      await f.close();
    }
  });
}

test("unreadable recovery content prevents all version deletion on the candidate page", async () => {
  const f = await fixture();
  try {
    const orphan = await f.stage("unreferenced version");
    await f.records.commit({ operationId: "seed", edits: [{ recordId: "seed", replace: true }] });
    await f.storage.recovery.capture(f.owner.workbenchId, new Date());
    await f.db.update(recovery_point_owners).set({ sha256: "0".repeat(64) });
    await expect(f.service.collect(f.owner, {})).rejects.toThrow("recovery file is missing");
    expect(await new Response(await f.service.read(f.owner, orphan)).text()).toBe("unreferenced version");
  } finally {
    await f.close();
  }
});

test("large collection scans resume and recheck a record published into an already scanned page", async () => {
  const f = await fixture();
  try {
    const asset = await f.stage("newly referenced after the first page");
    await f.records.commit({
      operationId: "many-records",
      edits: Array.from({ length: 36 }, (_, index) => ({
        recordId: `record-${String(index).padStart(2, "0")}`,
        replace: { index },
      })),
    });
    const first = await f.service.collect(f.owner, {});
    expect(first.removed).toBe(0);
    expect(first.nextCursor).toBe("proof:");
    await f.records.commit({ operationId: "pin-during-scan", edits: [{ recordId: "record-00", replace: { asset } }] });

    let cursor = first.nextCursor;
    for (let attempt = 0; cursor && attempt < 6; attempt++) {
      const page = await f.service.collect(f.owner, { cursor });
      expect(page.removed).toBe(0);
      cursor = page.nextCursor;
    }
    expect(cursor).toBeNull();
    expect(await new Response(await f.service.read(f.owner, asset)).text()).toBe(
      "newly referenced after the first page",
    );
  } finally {
    await f.close();
  }
});

test.each([
  "envelope",
  "admission",
] as const)("pending %s and a frozen session snapshot independently pin unreferenced assets", async (column) => {
  const f = await fixture();
  try {
    const pending = await f.stage("pending publication");
    const frozen = await f.stage("frozen session instruction");
    const orphan = await f.stage("unreferenced version");
    const queued = await prepareOrderedOperation(
      {
        operationId: "pending-publication",
        edits: [{ recordId: "pending", replace: { asset: pending } }],
      },
      new Map(),
    );
    const [owner] = await f.db.select().from(owners);
    // A pre-open authored save has its envelope but no published current record or receipt.
    await f.db.insert(storage_ordered_operations).values({
      owner_id: owner!.id,
      operation_id: queued.operationId,
      fingerprint: queued.fingerprint,
      request_fingerprint: queued.fingerprint,
      ...(column === "envelope"
        ? { envelope: new TextEncoder().encode(JSON.stringify(queued)) }
        : {
            admission: new TextEncoder().encode(
              JSON.stringify({ epoch: "synthetic-pending", operation: queued, dependencies: [] }),
            ),
          }),
    });
    await createSessionsDBService(f.db).create({
      project_id: f.owner.workbenchId,
      title: "Synthetic frozen session",
      agent: "native-instructions",
      instructionBinding: { extension_id: f.owner.extensionId, asset: frozen },
    });
    expect(
      (await f.db.select().from(storage_ordered_operations)).some(
        (row) => row.envelope !== null || row.admission !== null,
      ),
    ).toBe(true);
    expect(await f.service.collect(f.owner, {})).toMatchObject({ examined: 3, removed: 1 });
    await expect(f.service.read(f.owner, orphan)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await new Response(await f.service.read(f.owner, pending)).text()).toBe("pending publication");
    expect(await new Response(await f.service.read(f.owner, frozen)).text()).toBe("frozen session instruction");
  } finally {
    await f.close();
  }
});

test("recovery content pins a deleted asset after pending journal references are retired", async () => {
  const f = await fixture();
  try {
    const recovered = await f.stage("recovery-only content");
    const orphan = await f.stage("unreferenced version");
    await f.records.commit({ operationId: "saved", edits: [{ recordId: "saved", asset: recovered }] });
    await f.storage.recovery.capture(f.owner.workbenchId, new Date());
    await f.records.commit({ operationId: "clear", edits: [{ recordId: "saved", asset: null }] });
    expect((await f.records.read("saved")).asset).toBeNull();
    await f.records.commit({ operationId: "delete", edits: [{ recordId: "saved", deleted: true }] });
    // Isolate recovery reachability from the independently qualified pending-save root.
    await f.db.delete(storage_ordered_operations);
    expect(await f.service.collect(f.owner, {})).toMatchObject({ examined: 2, removed: 1 });
    await expect(f.service.read(f.owner, orphan)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await new Response(await f.service.read(f.owner, recovered)).text()).toBe("recovery-only content");
  } finally {
    await f.close();
  }
});
