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
} from "pstdio-db";
import { createAssetBytesStorage } from "pstdio-storage";
import { createRecordAssets } from "../features/extensions/command-environment/record-assets";
import { createAssetTransferService } from "./asset-transfer-service";

test("collection retains current and recoverable content and resumes after restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "asset-collection-"));
  const path = join(root, "db");
  const owner = { workbenchId: crypto.randomUUID(), extensionId: "example.assets" };
  const makeService = (db: Awaited<ReturnType<typeof createDb>>["db"], now = Date.now) =>
    createAssetTransferService({
      transfers: createAssetTransfersDBService(db),
      bytes: createAssetBytesStorage(join(root, "bytes")),
      now,
    });
  const first = await createDb({ path });
  try {
    await createProjectsDBService(first.db).create({ id: owner.workbenchId, name: "Synthetic assets" });
    const source = await createInstalledExtensionSourcesDBService(first.db).register({
      install_name: "assets",
      extension_id: owner.extensionId,
      display_name: "Assets",
      source_kind: "local_path",
      source_path: root,
    });
    await createExtensionInstancesDBService(first.db).create({
      installed_extension_id: source.id,
      scope_type: "project",
      scope_id: owner.workbenchId,
    });
    const service = makeService(first.db);
    const stage = (value: string) => service.stage(owner, value, new Blob([value], { type: "text/plain" }));
    const current = await stage("current");
    const saved = await stage("recovery");
    const orphan = await stage("orphan");
    const duplicate = await service.stage(owner, "orphan-copy", new Blob(["orphan"], { type: "text/plain" }));
    expect(orphan).toEqual(duplicate);
    const partial = { ...saved, sha256: "f".repeat(64) };
    await service.begin(owner, "abandoned", partial);
    await service.append(owner, "abandoned", 0, new Blob(["a"]).stream());
    const storage = createExtensionStorageDBService(first.db);
    const { records } = await storage.open({ owner, assets: createRecordAssets(service, owner) });
    await records.commit({
      operationId: "publish",
      edits: [
        { recordId: "saved", asset: saved },
        { recordId: "current", replace: { nested: current } },
      ],
    });
    await storage.recovery.capture(owner.workbenchId, new Date());
    await records.commit({ operationId: "delete", edits: [{ recordId: "saved", deleted: true }] });
    const early = await service.collect(owner, { limit: 3 });
    expect(early).toMatchObject({ examined: 3, removed: 0 });
    await first.close();

    const reopened = await createDb({ path });
    try {
      const collector = makeService(reopened.db, () => Date.now() + 25 * 60 * 60_000);
      const firstPage = await collector.collect(owner, { limit: 1 });
      expect(firstPage.examined).toBe(1);
      expect(firstPage.nextCursor).toMatch(/^versions:[A-Za-z0-9_-]+$/);
      const rest = await collector.collect(owner, { cursor: firstPage.nextCursor!, limit: 4 });
      expect(rest.nextCursor).toBe("transfers:");
      expect(firstPage.removed + rest.removed).toBe(1);
      const partials = await collector.collect(owner, { cursor: rest.nextCursor!, limit: 10 });
      expect(partials).toMatchObject({ removed: 1, nextCursor: null });
      expect(await collector.get(owner, "abandoned")).toMatchObject({ status: "cancelled" });
      await expect(collector.read(owner, orphan)).rejects.toMatchObject({ code: "ENOENT" });
      expect(await new Response(await collector.read(owner, current)).text()).toBe("current");
      expect(await new Response(await collector.read(owner, saved)).text()).toBe("recovery");
      expect((await collector.collect(owner, {})).removed).toBe(0);
    } finally {
      await reopened.close();
    }
  } finally {
    await first.close();
    await rm(root, { force: true, recursive: true });
  }
});

test("active transfers and publication under the owner lock protect bytes from collection", async () => {
  const root = await mkdtemp(join(tmpdir(), "asset-collection-race-"));
  const connection = await createDb({ path: ":memory:" });
  const heldTransfer = Promise.withResolvers<void>();
  const heldCommit = Promise.withResolvers<void>();
  try {
    const project = await createProjectsDBService(connection.db).create({ name: "Synthetic transfer" });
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
      scope_id: owner.workbenchId,
    });
    const service = createAssetTransferService({
      transfers: createAssetTransfersDBService(connection.db),
      bytes: createAssetBytesStorage(root),
      now: () => Date.now() + 25 * 60 * 60_000,
    });
    const blob = new Blob(["test bytes"], { type: "text/plain" });
    const asset = await service.stage(owner, "approved", blob);
    const transferReached = Promise.withResolvers<void>();
    const receive = service.receive(
      owner,
      "in-flight",
      {
        sha256: Bun.CryptoHasher.hash("sha256", "in flight", "hex"),
        byteLength: 9,
        mediaType: "text/plain",
      },
      async () => {
        transferReached.resolve();
        await heldTransfer.promise;
        return new Blob(["in flight"]).stream();
      },
    );
    await transferReached.promise;
    expect(await service.collect(owner, {})).toMatchObject({ blocked: "active_transfers", removed: 0 });
    heldTransfer.resolve();
    await receive;

    const verificationReached = Promise.withResolvers<void>();
    const assets = createRecordAssets(service, owner);
    const { records } = await createExtensionStorageDBService(connection.db).open({
      owner,
      assets: {
        ...assets,
        async verifyComplete(refs) {
          verificationReached.resolve();
          await heldCommit.promise;
          await assets.verifyComplete(refs);
        },
      },
    });
    const publication = records.commit({ operationId: "publish", edits: [{ recordId: "file", asset }] });
    await verificationReached.promise;
    const collection = service.collect(owner, {});
    heldCommit.resolve();
    await publication;
    expect(await collection).toMatchObject({ removed: 1 });
    expect(await new Response(await service.read(owner, asset)).text()).toBe("test bytes");
  } finally {
    heldTransfer.resolve();
    heldCommit.resolve();
    await connection.close();
    await rm(root, { force: true, recursive: true });
  }
});
