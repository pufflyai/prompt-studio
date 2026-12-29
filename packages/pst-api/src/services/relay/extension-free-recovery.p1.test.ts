import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRecordAssets } from "../../features/extensions/command-environment/record-assets";
import { documentPeer } from "../../features/extensions/publication/document-peer.fixture";
import { createTestExtensionSource } from "../../features/extensions/test-utils/create-test-extension-source";
import { createTestApp } from "../../test-utils/create-test-app";
import { nativeAccountFile } from "../account/native-account";
import { createNativeStore } from "../account/native-store";
import { until } from "../account/project-download-sources.fixture";

const notesSource = async (root: string, projectId: string) => {
  const notes = { installName: "notes", name: "notes", displayName: "Notes" };
  const sourcePath = createTestExtensionSource({ root, ...notes });
  return {
    ...notes,
    projectId,
    extensionId: "test.notes",
    sourcePath,
    manifest: await Bun.file(join(sourcePath, "package.json")).json(),
    version: "0.0.0",
  };
};

const createDevice = async (storageRoot: string, token: string) => {
  const databasePath = join(storageRoot, "pstdio.db");
  const handle = await createTestApp({ storageRoot, databasePath });
  handle.deps.accountService.devices = async () => [];
  const signIn = async (origin: string) => {
    await createNativeStore(nativeAccountFile(databasePath, storageRoot)).save({
      managerOrigin: origin,
      relayOrigin: origin,
      accountId: "owner",
      deviceId: (await handle.deps.environmentService.get()).environmentId,
      token,
    });
    await handle.deps.accountService.refresh();
  };
  return { ...handle, signIn, storageRoot };
};

test("a fresh device downloads project records and file bytes without installing their extension", async () => {
  const storageRoot = await mkdtemp(join(tmpdir(), "cloud-extension-free-"));
  const author = await createDevice(join(storageRoot, "author"), "author");
  const reader = await createDevice(join(storageRoot, "reader"), "reader");
  const authorProject = await author.deps.projectService.create({ name: "Existing Cloud project" });
  const peer = documentPeer([authorProject.id]);
  const owner = { workbenchId: authorProject.id, extensionId: "test.notes" };
  try {
    await author.deps.projectInfoService.write(authorProject.id, {
      name: authorProject.name,
      dataOwners: [owner.extensionId],
      dataOwnerInventoryComplete: true,
    });
    await author.deps.extensionService.enableInstalledSourceForProject(
      await notesSource(author.storageRoot, owner.workbenchId),
    );
    const text = "Recovered without the tool";
    const asset = await author.deps.assetTransferService.stage(owner, "note-file", new Blob([text]));
    const { records } = await author.deps.extensionStorageService.open({
      owner,
      assets: createRecordAssets(author.deps.assetTransferService, owner),
    });
    await records.commit({
      operationId: "note",
      edits: [{ recordId: "note", replace: { text }, asset }],
    });
    // A manually connected, signed-out author folds pending edits on project refresh.
    await author.signIn(peer.origin);
    expect(await until(async () => (await records.outcome("note"))?.state === "synced")).toBe(true);
    await reader.signIn(peer.origin);
    const syncStatus = async () =>
      (await reader.deps.projectService.get(authorProject.id)) &&
      (await reader.deps.accountService.projectSyncStatus(authorProject.id));
    const deadline = Date.now() + 8000;
    while ((await syncStatus())?.state !== "synced" && Date.now() < deadline) await Bun.sleep(20);
    const status = await syncStatus();
    expect({
      state: status?.state,
      pending: status?.sources
        ?.filter(({ downloaded }) => !downloaded)
        .map(({ id, phase, error }) => ({ id, phase, error })),
    }).toEqual({ state: "synced", pending: [] });

    expect((await reader.deps.projectService.list()).map(({ id }) => id)).toEqual([authorProject.id]);
    expect(await reader.deps.extensionService.listProjectExtensionInstances(authorProject.id)).toEqual([]);
    const recovered = await reader.deps.extensionStorageService.open({ owner });
    expect(await recovered.records.read("note")).toMatchObject({ value: { text }, asset });
    const downloaded = await reader.deps.assetTransferService.read(owner, asset);
    expect(await new Response(downloaded).text()).toBe(text);
    await reader.deps.projectInfoService.write(authorProject.id, { name: "Renamed after recovery" });
    await records.commit({
      operationId: "added-after-recovery",
      edits: [{ recordId: "second-note", replace: "Newer Cloud data" }],
    });
    expect(await until(async () => (await records.outcome("added-after-recovery"))?.state === "synced")).toBe(true);

    expect(await until(async () => (await recovered.records.read("second-note")).value === "Newer Cloud data")).toBe(
      true,
    );
    expect(
      await until(
        async () => (await author.deps.projectInfoService.read(authorProject.id)).name === "Renamed after recovery",
      ),
    ).toBe(true);
    expect((await reader.deps.projectService.list()).map(({ id }) => id)).toEqual([authorProject.id]);
    // The author can see the rename before this device receives its acknowledgement.
    // Settle that write before counting just the directory and record stream.
    // A fresh progress read can have an unknown total while another owner refreshes.
    // Check the state and count from the same observation.
    const waitForPending = async (count: number) => {
      const deadline = Date.now() + 8000;
      let status = await syncStatus();
      while (status?.pendingItems !== count && Date.now() < deadline) {
        await Bun.sleep(5);
        status = await syncStatus();
      }
      expect(status?.pendingItems).toBe(count);
      return status;
    };
    await waitForPending(0);
    // Migration markers belong to the directory even if the record stream has no queued edits.
    const directory = reader.deps.extensionStorageService.documents.open("records");
    await directory.transaction(owner, async ({ document }) => {
      document.getMap("data-migrations").set(JSON.stringify(["notes", 1]), true);
    });
    await waitForPending(1);
    // A disabled tool can still have local saves from before the device reconnected.
    await recovered.records.commit({
      operationId: "offline-save",
      edits: [{ recordId: "private-note", replace: "Unsent" }],
    });
    const waiting = await waitForPending(2);
    expect(waiting?.state).toBe("waiting-to-sync");
    expect(waiting?.sources?.find(({ id }) => id === owner.extensionId)?.pending).toBe(true);
    expect((await records.read("private-note")).exists).toBe(false);
    const row = await reader.deps.extensionService.syncInstalledSourceForProject(
      await notesSource(reader.storageRoot, owner.workbenchId),
    );
    const endpoint = `/v1/projects/${owner.workbenchId}/extensions/${row!.instance.id}`;
    const purge = await reader.app.request(`${endpoint}?deleteUserData=true`, { method: "DELETE" });
    expect(purge.status).toBe(409);
    expect((await purge.json()).error).toContain("Cloud");
    expect((await recovered.records.read("private-note")).value).toBe("Unsent");
    expect((await reader.app.request(endpoint, { method: "DELETE" })).status).toBe(204);
    expect((await recovered.records.read("note")).value).toEqual({ text });
  } finally {
    await Promise.all([author.close(), reader.close()]);
    await peer.close();
    await rm(storageRoot, { recursive: true, force: true });
  }
});
