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
import { startCoreDocumentSync } from "./core-documents";
import { startCoreRecordSync } from "./core-records";
import { legacyProjectInfo } from "./legacy-project-info";

for (const legacy of [false, true])
  test(`a fresh device downloads project records and file bytes without installing their extension (legacy: ${legacy})`, async () => {
    const author = await createTestApp();
    const storageRoot = await mkdtemp(join(tmpdir(), "cloud-extension-free-"));
    const reader = await createTestApp({ storageRoot });
    reader.deps.accountService.devices = async () => [];
    if (legacy)
      reader.deps.accountService.readManagedProjectPolicy = async () => {
        throw new Error("Tool policy is unavailable");
      };
    const authorProject = await author.deps.projectService.create({ name: "Existing Cloud project" });
    const peer = documentPeer([authorProject.id]);
    const stop = new AbortController();
    const owner = { workbenchId: authorProject.id, extensionId: legacy ? "pstdio.notes" : "test.notes" };
    const config = {
      accountId: "owner",
      environmentId: (await author.deps.environmentService.get()).environmentId,
      managerOrigin: peer.origin,
      relayOrigin: peer.origin,
      renewalGrant: "author",
      workbenchId: authorProject.id,
    };
    const access = async () => ({ token: "author", expiresAt: new Date(Date.now() + 60_000).toISOString() });
    const common = { config, access, signal: stop.signal, deps: author.deps, statusChanged: () => {} };
    const projectInfo = startCoreDocumentSync(common);
    const documents = startCoreRecordSync({ ...common, ownerId: owner.extensionId });

    try {
      await legacyProjectInfo(author.deps).write(authorProject.id, {
        name: authorProject.name,
        ...(legacy
          ? { dataOwners: ["example.newly-enabled"] }
          : { dataOwners: [owner.extensionId], dataOwnerInventoryComplete: true }),
      });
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
      expect(await until(async () => (await records.outcome("note"))?.state === "synced")).toBe(true);
      const { environmentId } = await reader.deps.environmentService.get();
      const store = createNativeStore(nativeAccountFile(":memory:", storageRoot));
      await store.save({
        managerOrigin: peer.origin,
        relayOrigin: peer.origin,
        accountId: "owner",
        deviceId: environmentId,
        token: "reader",
      });
      await reader.deps.accountService.refresh();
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

      if (legacy) expect(status?.toolSetup).toMatchObject({ state: "needs-attention" });
      expect((await reader.deps.projectService.list()).map(({ id }) => id)).toEqual([authorProject.id]);
      expect(await reader.deps.extensionService.listProjectExtensionInstances(authorProject.id)).toEqual([]);
      const recovered = await reader.deps.extensionStorageService.open({ owner });
      expect(await recovered.records.read("note")).toMatchObject({ value: { text }, asset });
      const downloaded = await reader.deps.assetTransferService.read(owner, asset);
      expect(await new Response(downloaded).text()).toBe(text);
      await legacyProjectInfo(reader.deps).write(authorProject.id, { name: "Renamed after recovery" });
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
          async () => (await legacyProjectInfo(author.deps).read(authorProject.id)).name === "Renamed after recovery",
        ),
      ).toBe(true);
      expect((await reader.deps.projectService.list()).map(({ id }) => id)).toEqual([authorProject.id]);
      // The author can see the rename before this device receives its acknowledgement.
      // Settle that write before counting just the directory and record stream.
      const pendingCount = (count: number) => until(async () => (await syncStatus())?.pendingItems === count, 8000);
      expect(await pendingCount(0)).toBe(true);
      // Migration markers belong to the directory even if the record stream has no queued edits.
      const directory = reader.deps.extensionStorageService.documents.open("records");
      await directory.transaction(owner, async ({ document }) => {
        document.getMap("data-migrations").set(JSON.stringify(["notes", 1]), true);
      });
      expect(await pendingCount(1)).toBe(true);
      // A disabled tool can still have local saves from before the device reconnected.
      await recovered.records.commit({
        operationId: "offline-save",
        edits: [{ recordId: "private-note", replace: "Unsent" }],
      });
      expect(await pendingCount(2)).toBe(true);
      const waiting = await syncStatus();
      expect(waiting?.state).toBe("waiting-to-sync");
      expect(waiting?.sources?.find(({ id }) => id === owner.extensionId)?.pending).toBe(true);
      expect((await records.read("private-note")).exists).toBe(false);
      if (!legacy) {
        const sourcePath = createTestExtensionSource({
          root: storageRoot,
          installName: "notes",
          name: "notes",
          displayName: "Notes",
        });
        const row = await reader.deps.extensionService.syncInstalledSourceForProject({
          projectId: owner.workbenchId,
          extensionId: owner.extensionId,
          sourcePath,
          installName: "notes",
          displayName: "Notes",
          name: "notes",
          manifest: await Bun.file(join(sourcePath, "package.json")).json(),
          version: "0.0.0",
        });
        const endpoint = `/v1/projects/${owner.workbenchId}/extensions/${row!.instance.id}`;
        const purge = await reader.app.request(`${endpoint}?deleteUserData=true`, { method: "DELETE" });
        expect(purge.status).toBe(409);
        expect((await purge.json()).error).toContain("Cloud");
        expect((await recovered.records.read("private-note")).value).toBe("Unsent");
        expect((await reader.app.request(endpoint, { method: "DELETE" })).status).toBe(204);
        expect((await recovered.records.read("note")).value).toEqual({ text });
      }
    } finally {
      stop.abort();
      await Promise.all([projectInfo.done, documents.done]);
      await Promise.all([author.close(), reader.close()]);
      await peer.close();
      await rm(storageRoot, { recursive: true, force: true });
    }
  });
