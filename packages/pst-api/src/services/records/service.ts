import { existsSync } from "node:fs";
import { join } from "node:path";
import { createStorageMigration } from "pst-api-contracts";
import type { Records } from "pst-api-contracts/extension-kernel";
import { createAssetBytesStorage, removeOwnedDirectory } from "pst-storage";
import type { Change, Store } from "pstdio-records";
import { NativeEvidenceFiles, openStore, Replica } from "pstdio-records";
import { createAssetTransferOperations } from "../asset-transfer-operations";
import { coreKinds } from "../core-records/kinds";
import { createPreferenceUsage } from "../core-records/preference-usage";
import { createProjectLinkAdmission } from "../core-records/project-link-admission";
import { resourceNumberPolicy } from "../core-records/resource-numbers/ordered-policy";
import type { SpaceAssetBinding } from "../record-storage/asset-binding";
import { createRecordAdmission } from "./admission";
import { cleanRecordSpaceAssets } from "./asset-cleanup";
import { createManagerAssetInput } from "./asset-input";
import { createSpaceAssets, createSpaceAssetTransfers } from "./assets";
import { createCoreRecordServices } from "./core-services";
import { createExtensionAssetRetirement, createExtensionRecordData } from "./extension-data";
import { createOwnerRecords } from "./facade";
import type { OpenRecordsSpace } from "./file-reference-guard";
import { validateFileReferences } from "./file-references";
import { readHostReferences } from "./host-references";
import { assertOwner, ownerKey } from "./identity";
import { createRecordKindService, recordKindDeclarations } from "./kind-declarations";
import { drainRecordSpaces, serializeRecordWork } from "./lifecycle";
import { LocalObservations } from "./local-observations";
import { createManagerReadModels } from "./model-manager-input";
import { createManagerNativeEngines } from "./native-manager";
import { createRecordPositions } from "./positions";
import { createProjectObservers } from "./project-observers";
import { createProjectRecovery } from "./recovery";
import { connectRecordsSpace, disconnectedOrderer } from "./relay";
import { privateFile, segment, spaceFile } from "./space-file";
import { createRecordSpaceRetirement } from "./space-retirement";
import type { AppRecordsInput, RecordsOwner, RecordsService, RecordsSpaceConnection } from "./types";

export interface SpaceHandle {
  store: Store;
  replica: Replica;
  key: string;
  disposers: Set<() => void | Promise<void>>;
  local: LocalObservations;
  validateReferences: (changes: Change[]) => void;
  assets?: SpaceAssetBinding;
  connection?: RecordsSpaceConnection;
}
const openReplica = (store: Store, device: string, nativeFiles: NativeEvidenceFiles) => {
  const replica = new Replica({
    store,
    device: device,
    schema: store.schema,
    orderedPolicy: resourceNumberPolicy,
    nativeEvidence: nativeFiles,
  });
  replica.orderer = disconnectedOrderer(store.meta());
  return replica;
};
// Register the whole write before queuing behind another operation. Removal
// waits for admitted migrations and the edits they make while draining.
const recordWriter = (
  owner: RecordsOwner,
  serial: ReturnType<typeof createManagerAssetInput>["serial"],
  work: AppRecordsInput["projectWork"],
) => {
  if (!work || owner.ownerId === "core") return serial;
  return <T>(key: string, action: () => Promise<T>) =>
    work.run(owner.projectId, () => serial(key, action), owner.signal);
};

const migrateOwner = async (
  owner: RecordsOwner,
  core: Records,
  version: number,
  callback: Parameters<Records["migrate"]>[1],
) => {
  if (!Number.isSafeInteger(version) || version < 0) throw new Error("Invalid migration version");
  const id = `migration:${owner.ownerId}`;
  const current = await core.get(id);
  const previous = Number(current?.value.version ?? 0);
  if (previous > version) throw new Error("Cannot downgrade extension data to an older migration version");
  if (previous === version) return;
  await callback(previous, createStorageMigration([ownerKey(owner), owner.ownerId, version]));
  owner.signal?.throwIfAborted();
  await core.commit({
    operationId: `migration:${owner.ownerId}:${version}`,
    edits: [{ id, kind: "migration", replace: { owner: owner.ownerId, version } }],
  });
};

/** Local project/private manager; relay attachment is a separate lifecycle operation. */
export const createAppRecordsServices = (input: AppRecordsInput) => {
  const nativeFiles = new NativeEvidenceFiles(input.storageRoot);
  const spaces = new Map<string, OpenRecordsSpace>();
  const peekFor = (owner: RecordsOwner) =>
    retirement.closed || retirement.isClosing(owner.projectId) ? undefined : spaces.get(ownerKey(owner))?.handle;
  const projectObservers = createProjectObservers(
    (handle) => !retirement.closed && spaces.get(handle.key)?.handle === handle,
  );
  const locks = new Map<string, Promise<void>>();
  const assetOperations = createAssetTransferOperations();
  const sourceAdmission = createProjectLinkAdmission((projectId, run) =>
    records.withProjectAdmission(projectId, "links", run),
  );
  const assertProject = (owner: RecordsOwner) => {
    assertOwner(owner.ownerId);
    // Core still needs its own records to inspect and retire the project.
    if (owner.ownerId !== "core") input.projectWork?.assertRecordAccess(owner.projectId);
    owner.signal?.throwIfAborted();
    if ((retirement.closed || retirement.isClosing(owner.projectId)) && !sourceAdmission.active(owner.projectId))
      throw new Error("Records service is closed or project is closing");
    const project = input.local.projects.get(owner.projectId);
    if (!project || project.deleted_at) throw new Error("Records project not found");
    if (owner.space?.type === "private") privateFile(owner.space.userId);
    if (owner.space?.type === "local-unclaimed" && owner.ownerId !== "core")
      throw new Error("Unclaimed history is host-internal");
  };
  const positions = createRecordPositions(input.local.meta, input.deviceId, assertProject);
  const serialize = <T>(key: string, run: () => Promise<T>) => serializeRecordWork(locks, key, run);
  const serial = <T>(key: string, run: () => Promise<T>) => {
    const projectId = key.slice(0, key.indexOf("\0"));
    return retirement.closed && !sourceAdmission.active(projectId)
      ? Promise.reject<T>(new Error("Records service is closed"))
      : serialize(key, run);
  };
  const spaceFor = (owner: RecordsOwner) => {
    assertProject(owner);
    const key = ownerKey(owner);
    const existing = spaces.get(key);
    if (existing) return existing.promise;
    const promise = Promise.resolve().then(async () => {
      const project = await input.local.projects.get(owner.projectId);
      owner.signal?.throwIfAborted();
      if (!project || project.deleted_at) throw new Error("Records project not found");
      assertProject(owner);
      const path = join(input.home, "records", segment(owner.projectId), spaceFile(owner.space));
      const store = openStore({
        path,
        upgradeJournal: input.upgradeJournal,
        prepareNotification: projectObservers.prepareNotification(owner),
        schema: recordKindDeclarations("core", coreKinds),
      });
      try {
        const replica = openReplica(store, input.deviceId, nativeFiles);
        const handle: SpaceHandle = {
          store,
          replica,
          key,
          disposers: new Set<() => void | Promise<void>>(),
          local: new LocalObservations(),
          validateReferences: (changes: Change[]) =>
            validateFileReferences({ files: input.local.files, projectId: owner.projectId, store, changes }),
        };
        projectObservers.attach(owner.projectId, handle, owner.space);
        const entry = spaces.get(key);
        if (entry?.promise === promise) {
          entry.handle = handle;
          entry.path = path;
        }
        return handle;
      } catch (error) {
        // Replica construction reads pending documents before the manager owns the handle.
        store.close();
        throw error;
      }
    });
    spaces.set(key, { projectId: owner.projectId, space: owner.space, promise });
    void promise.catch(() => {
      if (spaces.get(key)?.promise === promise) spaces.delete(key);
    });
    return promise;
  };
  const assetInput = (owner: RecordsOwner) =>
    createManagerAssetInput({
      owner,
      storageRoot: input.storageRoot,
      assertProject,
      open: spaceFor,
      serial,
      cleanupSerial: serialize,
      operations: assetOperations,
    });
  const readModels = createManagerReadModels({
    readModels: input.readModels,
    open: spaceFor,
    assertOwner: assertProject,
  });
  const cleanAssets = (entry: OpenRecordsSpace, handle: SpaceHandle) =>
    cleanRecordSpaceAssets({ ...entry, store: handle.store, storageRoot: input.storageRoot });
  const retirement = createRecordSpaceRetirement({
    drain: (projectId) => drainRecordSpaces({ spaces, locks, operations: assetOperations, projectId, cleanAssets }),
    stop: projectObservers.clear,
    afterClose: () => nativeFiles.close(),
  });
  const admission = createRecordAdmission();
  const forReadModels = (owner: RecordsOwner) => admission(owner).models(readModels.forOwner(owner));
  const forOwner = (
    owner: RecordsOwner,
    authorizeCommit?: () => Promise<void>,
    receiptOwnerId = owner.ownerId,
  ): Records => {
    const scoped = assetInput(owner);
    const run = recordWriter(owner, scoped.serial, input.projectWork);
    const migrate: Records["migrate"] = (version, callback) =>
      run("migration", async () => {
        // Core owns the checkpoint. Local uninstall must retire every receipt with the extension.
        const core = forOwner({ ...owner, ownerId: "core" }, undefined, owner.ownerId);
        await migrateOwner(owner, core, version, callback);
      });
    return createOwnerRecords({
      admission: admission(owner),
      receiptOwnerId,
      authorizeCommit,
      owner,
      deviceId: input.deviceId,
      space: scoped.space,
      assets: createSpaceAssets(scoped),
      serial: run,
      migrate,
      readModels: forReadModels(owner),
      positions: positions(owner),
    });
  };
  const records: RecordsService = {
    connectSpace(options) {
      if (options.space?.type === "local-unclaimed") throw new Error("Unclaimed history cannot sync");
      const owner = { projectId: options.projectId, ownerId: "core", space: options.space, signal: options.signal };
      assertProject(owner);
      return serial(`${options.projectId}\0binding\0${ownerKey(owner)}`, async () => {
        assertProject(owner);
        return connectRecordsSpace({ options, handle: await spaceFor(owner), assets: assetInput });
      });
    },
    referencePage: (query) => readHostReferences(spaceFor, query),
    withProjectAdmission(projectId, key, run) {
      assertProject({ projectId, ownerId: "core" });
      return serial(`${projectId}\0core-admission\0${key}`, async () => {
        assertProject({ projectId, ownerId: "core" });
        return run();
      });
    },
    subscribeProjectChanges(listener) {
      if (retirement.closed) throw new Error("Records service is closed");
      return projectObservers.subscribe(listener);
    },
    subscribeSpaceChanges(projectId, listener) {
      assertProject({ projectId, ownerId: "core" });
      return projectObservers.subscribeSpace(projectId, listener);
    },
    ...createRecordKindService({ open: spaceFor, peek: peekFor, assertOwner: assertProject }),
    forOwner: (owner, authorizeCommit) => forOwner(owner, authorizeCommit),
    forReadModels,
    prepareDeclaredReadModel: readModels.prepareDeclared,
    assertPreparedReadModel: readModels.assertPrepared,
    beginReadModelInstallation: readModels.beginInstallation,
    reconcileReadModels: readModels.reconcileAdmitted,
    forAssets(owner) {
      if (owner.space?.type === "local-unclaimed") throw new Error("Unclaimed history has no asset API");
      return createSpaceAssets(assetInput(owner));
    },
    forAssetTransfers(owner) {
      if (owner.space?.type === "local-unclaimed") throw new Error("Unclaimed history has no asset API");
      return createSpaceAssetTransfers(assetInput(owner));
    },
    async projectCreated(projectId) {
      await spaceFor({ projectId, ownerId: "core" });
    },
    async projectDeleted(projectId) {
      await records.closeProject(projectId);
      await removeOwnedDirectory(input.home, join(input.home, "records", segment(projectId)));
      await createAssetBytesStorage(input.storageRoot).removeProject(projectId);
    },
    closeProject: (projectId) => retirement.closeProject(projectId),
    close: () => retirement.close(),
  };
  const exists = (owner: RecordsOwner) =>
    spaces.has(ownerKey(owner)) ||
    existsSync(join(input.home, "records", segment(owner.projectId), spaceFile(owner.space)));
  const handles = { context: input, records, open: spaceFor, exists };
  return {
    records,
    subscribeRenumbered: projectObservers.subscribeRenumbered,
    recovery: createProjectRecovery(handles),
    extensionData: createExtensionRecordData(handles),
    extensionAssets: createExtensionAssetRetirement(input.storageRoot, assetOperations),
    nativeEngine: createManagerNativeEngines({
      files: nativeFiles,
      open: spaceFor,
      peek: peekFor,
      assertOwner: assertProject,
      serial,
    }),
    core: createCoreRecordServices({
      ...handles,
      peek: peekFor,
      serial,
      sourceAdmission,
      measure: createPreferenceUsage({ local: input.local, open: spaceFor, exists }),
      spaces: () => spaces.values(),
    }),
  };
};
