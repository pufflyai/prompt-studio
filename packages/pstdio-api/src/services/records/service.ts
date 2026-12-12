import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { createStorageMigration } from "pstdio-api-contracts";
import type { RecordKindDeclarations, Records } from "pstdio-api-contracts/extension-kernel";
import type { Change, Schema, Store } from "pstdio-records";
import { LocalOrderer, openStore, Replica } from "pstdio-records";
import { createAssetBytesStorage } from "pstdio-storage";
import { createAssetTransferOperations } from "../asset-transfer-operations";
import { coreKinds } from "../core-records/kinds";
import { createPreferenceUsage } from "../core-records/preference-usage";
import { createProjectLinkAdmission } from "../core-records/project-link-admission";
import { resourceNumberPolicy } from "../core-records/resource-numbers/ordered-policy";
import type { SpaceAssetBinding } from "../record-storage/asset-binding";
import { cleanRecordSpaceAssets } from "./asset-cleanup";
import { createManagerAssetInput } from "./asset-input";
import { createSpaceAssets, createSpaceAssetTransfers } from "./assets";
import { createCoreRecordServices } from "./core-services";
import { createOwnerRecords } from "./facade";
import type { OpenRecordsSpace } from "./file-reference-guard";
import { validateFileReferences } from "./file-references";
import { readHostReferences } from "./host-references";
import { assertOwner, kindName, ownerKey, requestHash } from "./identity";
import { drainRecordSpaces, serializeRecordWork } from "./lifecycle";
import { LocalObservations } from "./local-observations";
import { createRecordPositions } from "./positions";
import { createProjectObservers, kindRegistry } from "./project-observers";
import { connectRecordsSpace } from "./relay";
import type { AppRecordsInput, RecordsOwner, RecordsService, RecordsSpace, RecordsSpaceConnection } from "./types";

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
const segment = (value: string) => {
  if (!value || value === "." || value === ".." || /[/\\\0]/.test(value))
    throw new Error("Invalid records space identity");
  return value;
};
const privateFile = (userId: string) => {
  if (typeof userId !== "string" || !userId || userId.includes("\0")) throw new Error("Invalid private records owner");
  // The opaque identity includes manager origin and account; it is never a pathname segment.
  return `private-${requestHash(userId)}.db`;
};
const spaceFile = (space?: RecordsSpace) => {
  if (space?.type === "private") return privateFile(space.userId);
  if (space?.type === "local-unclaimed") return "local-unclaimed.db";
  return "project.db";
};
const declarations = (owner: string, kinds: RecordKindDeclarations) => {
  const schema: Schema = {};
  for (const [kind, definition] of Object.entries(kinds))
    schema[kindName(owner, kind)] = {
      indexes: [
        ["id"],
        ...(definition.indexes ?? []).map((index) => [...(index.equality ?? []), ...(index.orderBy ?? [])]),
      ],
      ...(definition.text && { text: [...definition.text] }),
      ...(definition.refs && { refs: definition.refs }),
    };
  return schema;
};

/** Local project/private manager; relay attachment is a separate lifecycle operation. */
export const createAppRecordsServices = (input: AppRecordsInput) => {
  let closed = false;
  const closing = new Set<string>();
  const spaces = new Map<string, OpenRecordsSpace>();
  const projectObservers = createProjectObservers((handle) => !closed && spaces.get(handle.key)?.handle === handle);
  const locks = new Map<string, Promise<void>>();
  const assetOperations = createAssetTransferOperations();
  const sourceAdmission = createProjectLinkAdmission((projectId, run) =>
    records.withProjectAdmission(projectId, "links", run),
  );
  const assertProject = (owner: RecordsOwner) => {
    assertOwner(owner.ownerId);
    owner.signal?.throwIfAborted();
    if ((closed || closing.has(owner.projectId)) && !sourceAdmission.active(owner.projectId))
      throw new Error("Records service is closed or project is closing");
    const project = input.local.projects.get(owner.projectId);
    if (!project || project.deleted_at) throw new Error("Records project not found");
    if (owner.space?.type === "private") privateFile(owner.space.userId);
    if (owner.space?.type === "local-unclaimed" && owner.ownerId !== "core")
      throw new Error("Unclaimed history is host-internal");
  };
  const positions = createRecordPositions(input.local.meta, input.deviceId);
  const serialize = <T>(key: string, run: () => Promise<T>) => serializeRecordWork(locks, key, run);
  const serial = <T>(key: string, run: () => Promise<T>) => {
    const projectId = key.slice(0, key.indexOf("\0"));
    return closed && !sourceAdmission.active(projectId)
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
      const file = spaceFile(owner.space);
      const path = join(input.home, "records", segment(owner.projectId), file);
      const store = openStore({
        path,
        schema: declarations("core", coreKinds),
      });
      const replica = new Replica({
        store,
        device: input.deviceId,
        schema: store.schema,
        orderedPolicy: resourceNumberPolicy,
      });
      if (!store.meta().joined) replica.orderer = new LocalOrderer();
      const handle: SpaceHandle = {
        store,
        replica,
        key,
        disposers: new Set<() => void | Promise<void>>(),
        local: new LocalObservations(),
        validateReferences: (changes: Change[]) =>
          validateFileReferences({ files: input.local.files, projectId: owner.projectId, store, changes }),
      };
      const entry = spaces.get(key);
      if (entry?.promise === promise) {
        entry.handle = handle;
        entry.path = path;
      }
      if (!owner.space || owner.space.type === "project") projectObservers.attach(owner.projectId, handle);
      return handle;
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
  const cleanAssets = (entry: OpenRecordsSpace, handle: SpaceHandle) =>
    cleanRecordSpaceAssets({ ...entry, store: handle.store, storageRoot: input.storageRoot });
  const forOwner = (owner: RecordsOwner) => {
    const scoped = assetInput(owner);
    const { space, serial: run } = scoped;
    const assets = createSpaceAssets(scoped);
    const migrate: Records["migrate"] = (version, callback) =>
      run("migration", async () => {
        if (!Number.isSafeInteger(version) || version < 0) throw new Error("Invalid migration version");
        const core = forOwner({ ...owner, ownerId: "core" });
        const id = `migration:${owner.ownerId}`;
        const current = await core.get(id);
        const previous = Number(current?.value.version ?? 0);
        if (previous >= version) return;
        await callback(previous, createStorageMigration([ownerKey(owner), owner.ownerId, version]));
        owner.signal?.throwIfAborted();
        await core.commit({
          operationId: `migration:${owner.ownerId}:${version}`,
          edits: [{ id, kind: "migration", replace: { owner: owner.ownerId, version } }],
        });
      });
    return createOwnerRecords({
      owner,
      deviceId: input.deviceId,
      space,
      assets,
      serial: run,
      migrate,
      positions: {
        between(a, b) {
          assertProject(owner);
          return positions.between(a, b);
        },
      },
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
      if (closed) throw new Error("Records service is closed");
      return projectObservers.subscribe(listener);
    },
    async projectKinds(projectId) {
      const handle = await spaceFor({ projectId, ownerId: "core" });
      await handle.store.durable();
      assertProject({ projectId, ownerId: "core" });
      return kindRegistry(handle.store.schema);
    },
    async registeredKinds(owner) {
      const handle = await spaceFor(owner);
      await handle.store.durable();
      assertProject(owner);
      return kindRegistry(handle.store.schema)
        .filter((entry) => entry.ownerId === owner.ownerId)
        .map(({ kind, indexes }) => ({ kind, indexes }));
    },
    async registerKinds(owner) {
      const space = await spaceFor(owner);
      space.store.registerKinds(declarations(owner.ownerId, owner.kinds));
      await space.store.durable();
    },
    forOwner,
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
      await rm(join(input.home, "records", segment(projectId)), { recursive: true, force: true });
      await createAssetBytesStorage(input.storageRoot).removeProject(projectId);
    },
    async closeProject(projectId) {
      closing.add(projectId);
      try {
        await drainRecordSpaces({ spaces, locks, operations: assetOperations, projectId, cleanAssets });
      } finally {
        closing.delete(projectId);
      }
    },
    async close() {
      closed = true;
      projectObservers.clear();
      await drainRecordSpaces({ spaces, locks, operations: assetOperations, cleanAssets });
    },
  };
  const measure = createPreferenceUsage({
    local: input.local,
    open: spaceFor,
    exists: (owner) => {
      const file = spaceFile(owner.space);
      return spaces.has(ownerKey(owner)) || existsSync(join(input.home, "records", segment(owner.projectId), file));
    },
  });
  return {
    records,
    core: createCoreRecordServices({
      context: input,
      records,
      open: spaceFor,
      exists: (owner) =>
        spaces.has(ownerKey(owner)) ||
        existsSync(join(input.home, "records", segment(owner.projectId), spaceFile(owner.space))),
      serial,
      sourceAdmission,
      measure,
      spaces: () => spaces.values(),
    }),
  };
};
