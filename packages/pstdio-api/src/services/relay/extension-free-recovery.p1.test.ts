import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRecordAssets } from "../../features/extensions/command-environment/record-assets";
import { documentPeer } from "../../features/extensions/publication/document-peer.fixture";
import { createTestApp } from "../../test-utils/create-test-app";
import { nativeAccountFile } from "../account/native-account";
import { createNativeStore } from "../account/native-store";
import { createProjectCopyStore } from "../account/project-copy-store";
import { until } from "../account/project-download-sources.fixture";
import { startCoreDocumentSync } from "./core-documents";
import { startCoreRecordSync } from "./core-records";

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
    const owner = { workbenchId: authorProject.id, extensionId: legacy ? "pstdio.notes" : "example.notes" };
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
      await author.deps.projectInfoService.write(authorProject.id, {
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
      const partial = await reader.deps.projectService.create({ name: "Partial download" });
      await reader.deps.accountService.recordCloudDiscovery(
        {
          ...config,
          workbenchId: partial.id,
          environmentId,
          renewalGrant: "reader",
        },
        partial.name,
      );
      const other = await reader.deps.projectService.create({ name: "Team project from another manager" });
      const copies = createProjectCopyStore(nativeAccountFile(":memory:", storageRoot));
      await copies.bindTeamProject(
        { projectId: other.id, accountId: "other-team", managerOrigin: "https://other.example.test" },
        async () => true,
      );
      await reader.deps.accountService.updateCloudPreferences({ enabled: false });
      expect(await reader.deps.accountService.status()).toMatchObject({
        cloudPaused: true,
        login: { accountId: "owner" },
      });
      expect(await reader.deps.accountService.projectSyncStatus(partial.id)).toMatchObject({
        state: "first-download-incomplete",
        offlineReady: false,
      });
      expect(await reader.deps.accountService.projectSyncStatus(authorProject.id)).toMatchObject({
        state: "offline",
        offlineReady: true,
      });
      const blocked = await reader.app.request(`/v1/projects/${partial.id}/open`, { method: "POST" });
      expect((await blocked.json()).error).toContain("has not finished downloading");
      expect(await reader.deps.accountService.projectSyncStatus(other.id)).toMatchObject({ state: "local" });
      await copies.write({
        projectId: other.id,
        accountId: "other-team",
        managerOrigin: "https://other.example.test",
        deviceId: environmentId,
        name: other.name,
        phase: "downloading",
      });
      expect(await reader.deps.accountService.projectSyncStatus(other.id)).toMatchObject({
        state: "first-download-incomplete",
        offlineReady: false,
      });
      await reader.deps.projectService.delete(partial.id);
      await reader.deps.projectService.delete(other.id);
      await reader.deps.projectInfoService.write(authorProject.id, { name: "Renamed during pause" });
      await records.commit({
        operationId: "added-while-paused",
        edits: [{ recordId: "second-note", replace: "Newer Cloud data" }],
      });
      expect(await until(async () => (await records.outcome("added-while-paused"))?.state === "synced")).toBe(true);
      expect((await recovered.records.read("second-note")).exists).toBe(false);
      expect((await author.deps.projectInfoService.read(authorProject.id)).name).toBe(authorProject.name);
      await reader.deps.accountService.updateCloudPreferences({ enabled: true });
      expect(await until(async () => (await recovered.records.read("second-note")).value === "Newer Cloud data")).toBe(
        true,
      );
      expect(
        await until(
          async () => (await author.deps.projectInfoService.read(authorProject.id)).name === "Renamed during pause",
        ),
      ).toBe(true);
      expect((await reader.deps.projectService.list()).map(({ id }) => id)).toEqual([authorProject.id]);
    } finally {
      stop.abort();
      await Promise.all([projectInfo.done, documents.done]);
      await Promise.all([author.close(), reader.close()]);
      await peer.close();
      await rm(storageRoot, { recursive: true, force: true });
    }
  });
