import { expect } from "bun:test";
import { createHash } from "node:crypto";
import { rename, symlink, unlink } from "node:fs/promises";
import { join } from "node:path";
import { createAssetTransfersDBService } from "pst-db";
import { createAssetBytesStorage } from "pst-storage";
import { expectRejection } from "../test-utils/expect-rejection";
import { createAssetTransferService } from "./asset-transfer-service";
import { uninstallProjectExtension } from "./extension-uninstall";
import { type LocalServices, testLocalServices } from "./local-services.test-fixture";
import { createRecordAssetTransferService } from "./record-storage/asset-service";

const setup = async (store: LocalServices, root: string) => {
  const project = await store.projects.create({ name: "Assets" });
  const owner = { workbenchId: project.id, extensionId: "example.assets" };
  const { sources, instances, extensionUserDataService: userData } = store;
  const source = await sources.register({
    install_name: "assets",
    extension_id: owner.extensionId,
    display_name: "Assets",
    source_kind: "local_path",
    source_path: join(root, "source"),
  });
  const instance = await instances.create({
    installed_extension_id: source.id,
    scope_type: "project",
    scope_id: project.id,
  });
  const bytes = createAssetBytesStorage(root);
  const service =
    "state" in store
      ? {
          ...createRecordAssetTransferService({
            records: store.state.manager.records,
            storageRoot: root,
            projectWork: store.state.projectWork,
          }),
          ...store.state.manager.extensionAssets,
        }
      : createAssetTransferService({ transfers: createAssetTransfersDBService(store.db), bytes });
  return { project, owner, instance, source, instances, sources, bytes, service, userData };
};

const reference = (value: string) => ({
  sha256: createHash("sha256").update(value).digest("hex"),
  byteLength: Buffer.byteLength(value),
  mediaType: "text/plain",
});

testLocalServices(
  "explicit owner purge reclaims orphan content and starts reinstalled transfers empty",
  async (store, root) => {
    const { owner, instance, bytes, service, userData } = await setup(store, root);
    const orphan = await service.stage(owner, "remove", new Blob(["orphan"], { type: "text/markdown" }));
    await service.begin(owner, "reused", reference("old-body"));
    await service.append(owner, "reused", 0, new Blob(["old"]).stream());
    expect(await bytes.progress(owner, "reused")).toBe(3);
    expect(await userData.hasUserData(instance.id)).toBe(true);
    const clear = async () => Boolean((await userData.deleteForInstance(instance.id)).clearedOwner);
    const entered = Promise.withResolvers<void>();
    const allowed = Promise.withResolvers<void>();
    const purge = service.purgeOwner(
      owner,
      async () => {
        entered.resolve();
        await allowed.promise;
        return clear();
      },
      async () => {
        expect(await bytes.progress(owner, "reused")).toBe(0);
      },
    );
    try {
      await entered.promise;
      await expectRejection(service.begin(owner, "retired-writer", reference("stale"))).toMatchObject({
        code: "ASSET_TRANSFER_CANCELLED",
      });
    } finally {
      allowed.resolve();
      await purge;
    }
    await service.purgeOwner(owner, clear, undefined);
    await expectRejection(service.read(owner, orphan)).toMatchObject({ code: "ENOENT" });
    expect(await bytes.progress(owner, "reused")).toBe(0);
    expect(await userData.hasUserData(instance.id)).toBe(false);
    expect(await service.get(owner, "reused")).toBeNull();
    expect(await service.begin(owner, "reused", reference("new"))).toMatchObject({
      status: "staging",
      uploadedByteLength: 0,
    });
    await service.append(owner, "reused", 0, new Blob(["new"]).stream());
    expect(await service.complete(owner, "reused")).toMatchObject({ status: "complete", asset: reference("new") });
  },
);

testLocalServices(
  "owner removal keeps its instance after byte cleanup failure and retries before reinstall",
  async (store, root) => {
    const { project, owner, instance, source, instances, sources, service, userData } = await setup(store, root);
    const orphan = await service.stage(owner, "orphan", new Blob(["orphan"], { type: "text/plain" }));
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
    // A linked storage ancestor must stop cleanup even after metadata was retired.
    const path = join(root, "asset-bytes");
    const moved = join(root, "retained");
    await rename(path, moved);
    await symlink(moved, path, "junction");
    try {
      await expectRejection(uninstall()).toThrow("ordinary host-owned directories");
    } finally {
      await unlink(path);
      await rename(moved, path);
    }
    expect(await instances.get(instance.id)).not.toBeNull();
    expect(await sources.get(source.id)).not.toBeNull();
    expect(await new Response(await service.read(owner, orphan)).text()).toBe("orphan");
    expect(await service.get(owner, "orphan")).toBeNull();
    await uninstall();
    expect(await instances.get(instance.id)).toBeNull();
    expect(await sources.get(source.id)).toBeNull();
    await expectRejection(service.read(owner, orphan)).toMatchObject({ code: "ENOENT" });
    await expectRejection(service.append(owner, "orphan", 0, new Blob(["late"]).stream())).toMatchObject({
      code: "ASSET_TRANSFER_NOT_FOUND",
    });
    const reinstalled = await sources.register({
      install_name: "assets",
      extension_id: owner.extensionId,
      display_name: "Assets",
      source_kind: "local_path",
      source_path: source.source_path,
    });
    await instances.create({ installed_extension_id: reinstalled.id, scope_type: "project", scope_id: project.id });
    expect(await service.begin(owner, "orphan", reference("fresh"))).toMatchObject({
      status: "staging",
      uploadedByteLength: 0,
    });
  },
);
