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
      expect(firstPage.nextCursor).toMatch(/^[a-f0-9]{64}$/);
      const rest = await collector.collect(owner, { cursor: firstPage.nextCursor!, limit: 3 });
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
