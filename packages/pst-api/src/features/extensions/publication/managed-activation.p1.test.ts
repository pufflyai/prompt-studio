import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TeamExtensionPolicy } from "pst-sync-contracts";
import { publishedPackageId, publishedSelectionId } from "../../../services/core-records/published-extension-read";
import { createPublishedToolActivation } from "../../../services/relay/published-tool-activation";
import { createTestApp } from "../../../test-utils/create-test-app";
import { expectRejection } from "../../../test-utils/expect-rejection";
import { testSqliteProjectHome } from "../../../test-utils/test-project-home";
import { createRecordFilesApi } from "../command-environment/blobs";
import { createRecordsStorageApi } from "../command-environment/records-storage";
import { createStorageApi } from "../command-environment/storage";
import { createTestExtensionSource } from "../test-utils/create-test-extension-source";
import { openLegacyPublicationCatalog as openPublishedCatalog } from "../test-utils/open-legacy-publication-catalog";
import { activatePublishedSet } from "./activate";
import { openPublishedCatalog as openCatalog, publishedEntries, publishedOwner } from "./catalog";
import { listPublishedChoices } from "./catalog-access";
import { packExtension } from "./package";
import { createPublicationStorageAccess } from "./storage-access";

test("team-required frozen tools override shared changes and remain installed after the requirement ends", async () => {
  const root = await mkdtemp(join(tmpdir(), "managed-activation-"));
  const app = await createTestApp();
  try {
    const project = await app.deps.projectService.create({ name: "Team recipient" });
    const source = createTestExtensionSource({ root, installName: "trusted", name: "unrelated", displayName: "Tools" });
    await writeFile(join(source, "payload.txt"), "trusted team revision");
    const bytes = await packExtension(source);
    const revision = new Bun.CryptoHasher("sha256").update(await bytes.arrayBuffer()).digest("hex");
    const extensionId = "test.unrelated";
    let policy: TeamExtensionPolicy[] = [
      {
        extensionId,
        selectionId: "required",
        required: {
          extensionId,
          selectionId: "required",
          name: "Tools",
          version: "0.0.0",
          revision,
        },
      },
    ];
    // Manager authorization and authenticated download are covered by their service integrations.
    // This boundary supplies their verified result to the real host activation and asset services.
    app.deps.accountService.readManagedProjectPolicy = async () => policy;
    app.deps.accountService.readCachedManagedProjectPolicy = async () => policy;
    let downloads = 0;
    app.deps.accountService.downloadManagedPackage = async () => {
      downloads++;
      return bytes;
    };

    await writeFile(join(source, "payload.txt"), "ordinary shared replacement");
    const other = await app.deps.assetTransferService.stage(
      publishedOwner(project.id),
      "ordinary",
      await packExtension(source),
    );
    const catalog = await openPublishedCatalog(app.deps, project.id);
    await catalog.records.commit({
      operationId: "untrusted-shared-selection",
      edits: [
        { recordId: `package:${other.sha256}`, replace: { extensionId, version: "0.0.0" }, asset: other },
        { recordId: extensionId, replace: { revision: other.sha256, enabled: false } },
      ],
    });
    const synchronize = async () =>
      activatePublishedSet(app.deps, project.id, publishedEntries(await listPublishedChoices(catalog)));
    const current = async () =>
      (await app.deps.extensionService.listProjectExtensionInstances(project.id)).find(
        (row) => row.installedSource.extension_id === extensionId,
      )!;
    await synchronize();
    expect((await current()).instance.enabled).toBe(true);
    const storage = createStorageApi(app.deps, {
      projectId: project.id,
      extensionId,
      extensionInstanceId: (await current()).instance.id,
    });
    await storage.set("managed-write", "allowed");
    await storage.migrate(1, async () => {
      await storage.set("managed-migration", "ran");
    });
    expect(await storage.get("managed-write")).toBe("allowed");
    expect(await storage.get("managed-migration")).toBe("ran");
    const superseded = createStorageApi(app.deps, {
      projectId: project.id,
      extensionId,
      extensionInstanceId: (await current()).instance.id,
      source: { version: "0.0.0", source_ref: `pstdio-published:${other.sha256}`, source_path: source },
    });
    await expectRejection(superseded.set("managed-write", "superseded code")).toThrow("Update");
    expect(await superseded.canMigrate()).toBe(false);
    // Data writes need the native decision and invoking revision, even if package bytes were evicted.
    await app.deps.assetTransferService.removeProjectBytes(project.id);
    await storage.set("managed-write", "native decision remains usable");
    await expectRejection(superseded.set("managed-write", "superseded code")).toThrow("Update");
    expect(await storage.canMigrate()).toBe(false);
    await app.deps.assetTransferService.stage(publishedOwner(project.id), `team-managed:${revision}`, bytes);
    await app.deps.assetTransferService.stage(publishedOwner(project.id), "ordinary", await packExtension(source));
    expect((await current()).installedSource.loaded_revision).toBe(revision);
    expect(await readFile(join((await current()).installedSource.source_path, "payload.txt"), "utf8")).toBe(
      "trusted team revision",
    );
    const installedId = (await current()).instance.id;
    await synchronize();
    expect((await current()).instance.id).toBe(installedId);
    expect(downloads).toBe(1);

    await catalog.records.commit({
      operationId: "untrusted-malformed-selection",
      edits: [{ recordId: extensionId, replace: { malformed: true }, deleted: false }],
    });
    await synchronize();
    expect((await current()).instance.enabled).toBe(true);

    await storage.set("managed-write", "malformed selector ignored");
    await storage.migrate(2, async () => {
      await storage.set("managed-migration", "malformed selector ignored");
    });
    expect(await storage.get("managed-migration")).toBe("malformed selector ignored");

    await catalog.records.commit({
      operationId: "untrusted-shared-removal",
      edits: [{ recordId: extensionId, deleted: true }],
    });
    await synchronize();
    expect((await current()).instance.enabled).toBe(true);
    await writeFile(join((await current()).installedSource.source_path, "payload.txt"), "local substitution");
    await synchronize();
    expect(await readFile(join((await current()).installedSource.source_path, "payload.txt"), "utf8")).toBe(
      "trusted team revision",
    );

    const activation = createPublishedToolActivation({
      deps: app.deps,
      projectId: project.id,
      signal: new AbortController().signal,
      requiredOwners: () => {},
    });
    activation.select("same policy");
    await activation.done();
    expect(activation.status()).toBeUndefined();
    await rm((await current()).installedSource.source_path, { recursive: true, force: true });
    activation.retry();
    await activation.done();
    expect(activation.status()).toBeUndefined();
    expect(await readFile(join((await current()).installedSource.source_path, "payload.txt"), "utf8")).toBe(
      "trusted team revision",
    );

    await catalog.records.commit({
      operationId: "untrusted-managed-baseline",
      edits: [{ recordId: `package:${revision}`, replace: { extensionId, version: "0.0.0" }, asset: other }],
    });
    policy = [{ extensionId, selectionId: "released", required: null }];
    const releasedId = (await current()).instance.id;
    await synchronize();
    expect((await current()).instance.id).toBe(releasedId);
    expect((await current()).instance.enabled).toBe(true);

    await catalog.change(extensionId, undefined, ({ records }) =>
      records.commit({
        operationId: "explicit-released-removal",
        edits: [{ recordId: extensionId, deleted: true }],
      }),
    );
    await synchronize();
    expect((await current()).instance.enabled).toBe(false);

    // A new explicit ordinary choice is accepted under the released policy decision.
    await catalog.select({ extensionId, revision: other.sha256, version: "0.0.0", enabled: true }, other);
    await synchronize();
    expect((await current()).instance.enabled).toBe(true);
    expect((await current()).installedSource.loaded_revision).toBe(other.sha256);

    const previousPath = (await current()).installedSource.source_path;
    policy = [
      {
        extensionId,
        selectionId: "invalid-update",
        required: {
          extensionId,
          selectionId: "invalid-update",
          name: "Tools",
          version: "0.0.0",
          revision: "c".repeat(64),
        },
      },
    ];
    await expectRejection(synchronize()).toThrow();
    expect((await current()).installedSource.source_path).toBe(previousPath);
    expect(await readFile(join(previousPath, "payload.txt"), "utf8")).toBe("ordinary shared replacement");
  } finally {
    await app.close();
    await rm(root, { recursive: true, force: true });
  }
});

testSqliteProjectHome(
  "required tools keep control of data until an explicit choice after release",
  async ({ root, mode, open }) => {
    const app = await open();
    try {
      const { deps } = app;
      const { id: projectId } = await deps.projectService.create({ name: "Managed tools" });
      const source = createTestExtensionSource({
        root,
        extensionApiMode: mode,
        installName: "team",
        name: "unrelated",
        displayName: "Tools",
      });
      const extensionId = "test.unrelated";
      await writeFile(join(source, "extension.ts"), "export default {storage:{kinds:{state:{}}}};");
      await writeFile(join(source, "payload.txt"), "trusted");
      const bytes = await packExtension(source);
      const revision = new Bun.CryptoHasher("sha256").update(await bytes.arrayBuffer()).digest("hex");
      let policy: TeamExtensionPolicy[] = [];
      deps.accountService.readManagedProjectPolicy = async () => policy;
      deps.accountService.readCachedManagedProjectPolicy = async () => policy;
      let downloads = 0;
      deps.accountService.downloadManagedPackage = async () => {
        downloads++;
        return bytes;
      };
      const catalog = await openCatalog(deps, projectId);
      if (catalog.storage !== "records") throw new Error("Expected SQLite catalog");
      const ordinary = async () => {
        await writeFile(join(source, "payload.txt"), "ordinary");
        return catalog.assets.stage({ operationId: "ordinary", source: await packExtension(source) });
      };
      const other = await ordinary();
      const base = { extensionId, version: "0.0.0", revision: other.sha256 };
      await catalog.select({ ...base, enabled: false }, other);
      const required = { extensionId, selectionId: "managed", revision, version: "0.0.0", name: "Tools" };
      policy = [{ extensionId, selectionId: required.selectionId, required }];
      const synchronize = async () =>
        activatePublishedSet(deps, projectId, publishedEntries(await listPublishedChoices(catalog)));
      const current = async () =>
        (await deps.extensionService.listProjectExtensionInstances(projectId)).find(
          (row) => row.installedSource.extension_id === extensionId,
        )!;
      await synchronize();
      const selected = await current();
      expect(selected.instance.enabled).toBe(true);
      expect(selected.installedSource.loaded_revision).toBe(revision);
      await deps.extensionRuntimeCatalog.ensureReady(projectId);
      const input = { projectId, extensionId, extensionInstanceId: selected.instance.id };
      const api = (source: typeof selected.installedSource) =>
        createRecordsStorageApi({
          ...input,
          records: deps.recordsService!,
          files: createRecordFilesApi(deps, input),
          access: createPublicationStorageAccess(deps, { ...input, source }),
        }).records;
      const storage = api(selected.installedSource);
      const superseded = api({
        ...selected.installedSource,
        source_ref: `pstdio-published:${other.sha256}`,
        source_path: source,
      });
      const save = (port: typeof storage, value: string) =>
        port.commit({ operationId: crypto.randomUUID(), edits: [{ id: "saved", kind: "state", replace: { value } }] });
      await save(storage, "first");
      await expectRejection(save(superseded, "stale")).toThrow("Update");
      expect(await superseded.canMigrate()).toBe(false);
      await storage.migrate(1, async () => {
        await save(storage, "migrated");
      });
      expect((await storage.get("saved"))?.value).toEqual({ value: "migrated" });
      await deps.assetTransferService.removeProjectBytes(projectId);
      await save(storage, "offline");
      await expectRejection(save(superseded, "stale")).toThrow("Update");
      expect(await storage.canMigrate()).toBe(false);
      await catalog.assets.stage({ operationId: `team-managed:${revision}`, source: bytes });
      await ordinary();
      expect(await storage.canMigrate()).toBe(true);
      const core = deps.recordsService!.forOwner({ projectId, ownerId: "core" });
      const editSelector = async (value: { removed: boolean; revision: string }) => {
        await core.commit({
          operationId: crypto.randomUUID(),
          edits: [
            {
              kind: "published-extension",
              id: publishedSelectionId(extensionId),
              replace: { type: "selection", extensionId, enabled: false, ...value },
            },
          ],
        });
        await synchronize();
        expect((await current()).instance.enabled).toBe(true);
      };
      await editSelector({ removed: false, revision: "bad" });
      await storage.migrate(2, async () => {
        await save(storage, "migration after invalid selector");
      });
      expect((await storage.get("saved"))?.value.value).toBe("migration after invalid selector");
      await editSelector({ removed: true, revision: other.sha256 });
      await writeFile(join((await current()).installedSource.source_path, "payload.txt"), "local substitution");
      await synchronize();
      expect(await readFile(join((await current()).installedSource.source_path, "payload.txt"), "utf8")).toBe(
        "trusted",
      );
      await rm((await current()).installedSource.source_path, { recursive: true, force: true });
      await synchronize();
      expect(await readFile(join((await current()).installedSource.source_path, "payload.txt"), "utf8")).toBe(
        "trusted",
      );
      expect(downloads).toBe(1);
      await core.commit({
        operationId: "wrong-baseline",
        edits: [
          {
            kind: "published-extension",
            id: publishedPackageId(revision),
            replace: { type: "package", extensionId, version: "0.0.0", asset: { $asset: other } },
          },
        ],
      });
      policy = [{ extensionId, selectionId: "released", required: null }];
      const released = (await current()).instance.id;
      await synchronize();
      expect((await current()).instance.id).toBe(released);
      expect((await current()).instance.enabled).toBe(true);
      const undo = await catalog.remove(extensionId);
      expect(undo).toBeDefined();
      expect(await catalog.remove(extensionId)).toBeUndefined();
      expect(await catalog.restore(undo!)).toBe(true);
      await synchronize();
      expect((await current()).instance.enabled).toBe(true);
      await catalog.remove(extensionId);
      await synchronize();
      expect((await current()).instance.enabled).toBe(false);
      await catalog.select({ ...base, enabled: true }, other);
      await synchronize();
      expect((await current()).installedSource.loaded_revision).toBe(other.sha256);
      expect((await current()).instance.enabled).toBe(true);
      policy = [
        {
          extensionId,
          selectionId: "invalid",
          required: { ...required, selectionId: "invalid", revision: "c".repeat(64) },
        },
      ];
      await expectRejection(synchronize()).toThrow();
      expect(await readFile(join((await current()).installedSource.source_path, "payload.txt"), "utf8")).toBe(
        "ordinary",
      );
      policy = [{ extensionId, selectionId: "latest-release", required: null }];
      await editSelector({ removed: true, revision: other.sha256 });
      const uninstall = await app.app.request(`/v1/projects/${projectId}/extensions/${(await current()).instance.id}`, {
        method: "DELETE",
      });
      expect(uninstall.status).toBe(204);
      expect(await catalog.read(extensionId)).toMatchObject({ removed: true, teamPolicyRevision: "latest-release" });
    } finally {
      await app.close();
    }
  },
  30000,
);
