import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createAssetTransfersDBService,
  createDb,
  createExtensionInstancesDBService,
  createExtensionUserDataDBService,
  createInstalledExtensionSourcesDBService,
  createProjectsDBService,
  createSessionsDBService,
} from "pstdio-db";
import { createAssetBytesStorage } from "pstdio-storage";
import { createAssetTransferService } from "./asset-transfer-service";
import { uninstallProjectExtension } from "./extension-uninstall";

const reference = (value: string) => ({
  sha256: createHash("sha256").update(value).digest("hex"),
  byteLength: Buffer.byteLength(value),
  mediaType: "text/plain",
});

test("explicit owner purge reclaims orphan content, preserves a session pin, and starts reinstalled transfers empty", async () => {
  const root = await mkdtemp(join(tmpdir(), "asset-owner-purge-"));
  const connection = await createDb({ path: ":memory:" });
  try {
    const project = await createProjectsDBService(connection.db).create({ name: "Assets" });
    const owner = { workbenchId: project.id, extensionId: "example.assets" };
    const source = await createInstalledExtensionSourcesDBService(connection.db).register({
      install_name: "assets",
      extension_id: owner.extensionId,
      display_name: "Assets",
      source_kind: "local_path",
      source_path: root,
    });
    const instance = await createExtensionInstancesDBService(connection.db).create({
      installed_extension_id: source.id,
      scope_type: "project",
      scope_id: project.id,
    });
    const transfers = createAssetTransfersDBService(connection.db);
    const bytes = createAssetBytesStorage(root);
    const service = createAssetTransferService({ transfers, bytes, now: () => Date.now() + 25 * 60 * 60_000 });
    const retained = await service.stage(owner, "keep", new Blob(["kept"], { type: "text/markdown" }));
    const orphan = await service.stage(owner, "remove", new Blob(["orphan"], { type: "text/markdown" }));
    const sessions = createSessionsDBService(connection.db);
    const session = await sessions.create({
      project_id: project.id,
      title: "Kept transcript",
      agent: "native-instructions",
      status: "completed",
      instructionBinding: { extension_id: owner.extensionId, asset: retained },
    });
    await service.begin(owner, "reused", reference("old-body"));
    await service.append(owner, "reused", 0, new Blob(["old"]).stream());
    expect(await bytes.progress(owner, "reused")).toBe(3);
    const userData = createExtensionUserDataDBService(connection.db);
    expect(await userData.hasUserData(instance.id)).toBe(true);
    const clear = async () => Boolean((await userData.deleteForInstance(instance.id)).clearedOwner);
    const entered = Promise.withResolvers<void>();
    const allowed = Promise.withResolvers<void>();
    const purge = service.purgeOwner(owner, async () => {
      entered.resolve();
      await allowed.promise;
      return clear();
    });
    try {
      await entered.promise;
      await expect(service.begin(owner, "retired-writer", reference("stale"))).rejects.toMatchObject({
        code: "ASSET_TRANSFER_CANCELLED",
      });
    } finally {
      allowed.resolve();
      await purge;
    }
    await service.purgeOwner(owner, clear);
    await expect(service.read(owner, orphan)).rejects.toMatchObject({ code: "ENOENT" });
    expect(await bytes.progress(owner, "reused")).toBe(0);
    expect(await userData.hasUserData(instance.id)).toBe(false);
    expect(await transfers.get(owner, "reused")).toBeNull();
    expect(await service.begin(owner, "reused", reference("new"))).toMatchObject({
      status: "staging",
      uploadedByteLength: 0,
    });
    await service.append(owner, "reused", 0, new Blob(["new"]).stream());
    expect(await service.complete(owner, "reused")).toMatchObject({ status: "complete", asset: reference("new") });
    expect(await new Response(await service.read(owner, retained)).text()).toBe("kept");
    expect(await sessions.remove(session.id, async () => {})).toMatchObject({ status: "removed" });
    await service.collect(owner, {});
    await expect(service.read(owner, retained)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await connection.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("owner removal keeps its instance after byte cleanup failure and retries before reinstall", async () => {
  const root = await mkdtemp(join(tmpdir(), "asset-owner-purge-retry-"));
  const connection = await createDb({ path: ":memory:" });
  try {
    const project = await createProjectsDBService(connection.db).create({ name: "Synthetic retry" });
    const owner = { workbenchId: project.id, extensionId: "example.assets" };
    const sources = createInstalledExtensionSourcesDBService(connection.db);
    const source = await sources.register({
      install_name: "assets",
      extension_id: owner.extensionId,
      display_name: "Assets",
      source_kind: "local_path",
      source_path: root,
    });
    const instances = createExtensionInstancesDBService(connection.db);
    const instance = await instances.create({
      installed_extension_id: source.id,
      scope_type: "project",
      scope_id: project.id,
    });
    const transfers = createAssetTransfersDBService(connection.db);
    const bytes = createAssetBytesStorage(root);
    let fail = true;
    const service = createAssetTransferService({
      transfers,
      bytes: {
        ...bytes,
        async purgeOwner(...args) {
          if (fail) {
            fail = false;
            throw new Error("Synthetic byte cleanup failure");
          }
          await bytes.purgeOwner(...args);
        },
      },
    });
    const orphan = await service.stage(owner, "orphan", new Blob(["orphan"], { type: "text/plain" }));
    const userData = createExtensionUserDataDBService(connection.db);
    const uninstall = () =>
      uninstallProjectExtension(
        {
          extensionInstancesService: instances,
          installedExtensionSourcesService: sources,
          extensionUserDataService: userData,
          assetTransferService: service,
          recovery: { exclusive: async (_projectId, run) => run() },
          notifyInstalledSourcesChanged: async () => {},
        },
        { instanceId: instance.id, projectId: project.id, deleteUserData: true },
      );
    await expect(uninstall()).rejects.toThrow("Synthetic byte cleanup failure");
    expect(await instances.get(instance.id)).not.toBeNull();
    expect(await sources.get(source.id)).not.toBeNull();
    expect(await new Response(await service.read(owner, orphan)).text()).toBe("orphan");
    expect(await transfers.get(owner, "orphan")).toBeNull();
    await uninstall();
    expect(await instances.get(instance.id)).toBeNull();
    expect(await sources.get(source.id)).toBeNull();
    await expect(service.read(owner, orphan)).rejects.toMatchObject({ code: "ENOENT" });
    await expect(service.append(owner, "orphan", 0, new Blob(["late"]).stream())).rejects.toMatchObject({
      code: "ASSET_TRANSFER_NOT_FOUND",
    });
    const reinstalled = await sources.register({
      install_name: "assets",
      extension_id: owner.extensionId,
      display_name: "Assets",
      source_kind: "local_path",
      source_path: root,
    });
    await instances.create({ installed_extension_id: reinstalled.id, scope_type: "project", scope_id: project.id });
    expect(await service.begin(owner, "orphan", reference("fresh"))).toMatchObject({
      status: "staging",
      uploadedByteLength: 0,
    });
  } finally {
    await connection.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("owner retirement waits for a verified session binding and refuses admission after purge", async () => {
  const root = await mkdtemp(join(tmpdir(), "asset-purge-admission-"));
  const connection = await createDb({ path: ":memory:" });
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  try {
    const project = await createProjectsDBService(connection.db).create({ name: "Assets" });
    const owner = { workbenchId: project.id, extensionId: "example.assets" };
    const service = createAssetTransferService({
      transfers: createAssetTransfersDBService(connection.db),
      bytes: createAssetBytesStorage(root),
    });
    const pinned = await service.stage(owner, "pin", new Blob(["pinned"], { type: "text/markdown" }));
    const orphan = await service.stage(owner, "orphan", new Blob(["orphan"], { type: "text/markdown" }));
    const sessions = createSessionsDBService(connection.db);
    const bind = (asset: typeof pinned) =>
      sessions.create({
        project_id: project.id,
        title: "Session",
        agent: "native-instructions",
        status: "completed",
        instructionBinding: { extension_id: owner.extensionId, asset },
      });
    const admission = service.withVerifiedVersion(owner, pinned, async () => {
      entered.resolve();
      await release.promise;
      return bind(pinned);
    });
    await entered.promise;
    const retire = service.purgeOwner(owner, async () => true);
    try {
      await expect(service.withVerifiedVersion(owner, orphan, () => bind(orphan))).rejects.toMatchObject({
        code: "ASSET_TRANSFER_CANCELLED",
      });
    } finally {
      release.resolve();
      await Promise.all([admission, retire]);
    }
    expect(await new Response(await service.read(owner, pinned)).text()).toBe("pinned");
    await expect(service.withVerifiedVersion(owner, orphan, () => bind(orphan))).rejects.toMatchObject({
      code: "ENOENT",
    });
  } finally {
    release.resolve();
    await connection.close();
    await rm(root, { force: true, recursive: true });
  }
});
