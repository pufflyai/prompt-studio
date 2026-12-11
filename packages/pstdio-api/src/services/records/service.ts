import { existsSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { createStorageMigration } from "pstdio-api-contracts";
import type { RecordKindDeclarations, Records } from "pstdio-api-contracts/extension-kernel";
import type { Schema, Store } from "pstdio-records";
import { between, LocalOrderer, openStore, Replica } from "pstdio-records";
import { createAssetBytesStorage } from "pstdio-storage";
import { coreKinds } from "../core-records/kinds";
import { createPreferenceUsage } from "../core-records/preference-usage";
import { createCorePreferences } from "../core-records/preferences";
import { createCoreProjectInfo } from "../core-records/project-info";
import { createSpaceAssets } from "./assets";
import { createOwnerRecords } from "./facade";
import { assertOwner, kindName, ownerKey, requestHash } from "./identity";
import { LocalObservations } from "./local-observations";
import type { AppRecordsInput, RecordsOwner, RecordsService } from "./types";

export interface SpaceHandle {
  store: Store;
  replica: Replica;
  key: string;
  disposers: Set<() => void>;
  local: LocalObservations;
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
  const spaces = new Map<string, { projectId: string; promise: Promise<SpaceHandle> }>();
  const locks = new Map<string, Promise<void>>();
  const assertProject = (owner: RecordsOwner) => {
    assertOwner(owner.ownerId);
    owner.signal?.throwIfAborted();
    if (closed || closing.has(owner.projectId)) throw new Error("Records service is closed or project is closing");
    const project = input.local.projects.get(owner.projectId);
    if (!project || project.deleted_at) throw new Error("Records project not found");
    if (owner.space?.type === "private") privateFile(owner.space.userId);
  };
  const positions: Records["positions"] = {
    between(a, b) {
      const previous = input.local.meta.get("records.position-counter") ?? 0;
      if (
        typeof previous !== "number" ||
        !Number.isSafeInteger(previous) ||
        previous < 0 ||
        previous >= Number.MAX_SAFE_INTEGER
      )
        throw new Error("Invalid records position counter");
      const next = previous + 1;
      input.local.meta.set("records.position-counter", next);
      const cycle = 62 ** 5;
      return between(a, b, `${input.deviceId}:${Math.floor(next / cycle)}`, next % cycle);
    },
  };
  const serial = <T>(key: string, run: () => Promise<T>) => {
    if (closed) return Promise.reject<T>(new Error("Records service is closed"));
    const next = (locks.get(key) ?? Promise.resolve()).then(run);
    const tail = next.then(
      () => {},
      () => {},
    );
    locks.set(key, tail);
    void tail.then(() => {
      if (locks.get(key) === tail) locks.delete(key);
    });
    return next;
  };
  const spaceFor = (owner: RecordsOwner) => {
    assertOwner(owner.ownerId);
    owner.signal?.throwIfAborted();
    if (closed || closing.has(owner.projectId)) return Promise.reject(new Error("Records project is closing"));
    const key = ownerKey(owner);
    const existing = spaces.get(key);
    if (existing) return existing.promise;
    const promise = Promise.resolve().then(async () => {
      const project = await input.local.projects.get(owner.projectId);
      owner.signal?.throwIfAborted();
      if (!project || project.deleted_at) throw new Error("Records project not found");
      if (closed || closing.has(owner.projectId)) throw new Error("Records project is closing");
      const file = owner.space?.type === "private" ? privateFile(owner.space.userId) : "project.db";
      const store = openStore({
        path: join(input.home, "records", segment(owner.projectId), file),
        schema: declarations("core", coreKinds),
      });
      const replica = new Replica({ store, device: input.deviceId, schema: store.schema });
      if (!store.meta().joined) replica.orderer = new LocalOrderer();
      return { store, replica, key, disposers: new Set<() => void>(), local: new LocalObservations() };
    });
    spaces.set(key, { projectId: owner.projectId, promise });
    void promise.catch(() => {
      if (spaces.get(key)?.promise === promise) spaces.delete(key);
    });
    return promise;
  };
  const forOwner = (owner: RecordsOwner) => {
    assertProject(owner);
    const space = () => spaceFor(owner);
    const run = <T>(key: string, action: () => Promise<T>) =>
      serial(`${owner.projectId}\0${ownerKey(owner)}\0${owner.ownerId}\0${key}`, action);
    const assets = createSpaceAssets({
      owner,
      storageRoot: input.storageRoot,
      space,
      cleanupSpace: () => spaceFor({ ...owner, signal: undefined }),
      serial: run,
    });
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
  const closeEntries = async (projectId?: string) => {
    for (const [key, entry] of [...spaces]) {
      if (projectId && entry.projectId !== projectId) continue;
      spaces.delete(key);
      const opened = await entry.promise.catch(() => undefined);
      if (!opened) continue;
      for (const dispose of opened.disposers) dispose();
      try {
        await opened.store.durable();
      } finally {
        opened.store.close();
      }
    }
  };
  const records: RecordsService = {
    async registeredKinds(owner) {
      const handle = await spaceFor(owner);
      await handle.store.durable();
      owner.signal?.throwIfAborted();
      return Object.entries(handle.store.schema)
        .filter(([kind]) => kind.startsWith(`${owner.ownerId}/`))
        .map(([kind, definition]) => ({
          kind: kind.slice(owner.ownerId.length + 1),
          indexes: structuredClone(definition.indexes ?? []),
        }))
        .sort((a, b) => a.kind.localeCompare(b.kind));
    },
    async registerKinds(owner) {
      const space = await spaceFor(owner);
      space.store.registerKinds(declarations(owner.ownerId, owner.kinds));
      await space.store.durable();
    },
    forOwner,
    forAssets(owner) {
      assertProject(owner);
      return createSpaceAssets({
        owner,
        storageRoot: input.storageRoot,
        space: () => spaceFor(owner),
        cleanupSpace: () => spaceFor({ ...owner, signal: undefined }),
        serial: (key, action) => serial(`${owner.projectId}\0${ownerKey(owner)}\0${key}`, action),
      });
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
        await Promise.all([...locks].filter(([key]) => key.startsWith(`${projectId}\0`)).map(([, tail]) => tail));
        await closeEntries(projectId);
      } finally {
        closing.delete(projectId);
      }
    },
    async close() {
      closed = true;
      await Promise.all(locks.values());
      await closeEntries();
    },
  };
  const measure = createPreferenceUsage({
    local: input.local,
    open: spaceFor,
    exists: (owner) => {
      const file = owner.space?.type === "private" ? privateFile(owner.space.userId) : "project.db";
      return spaces.has(ownerKey(owner)) || existsSync(join(input.home, "records", segment(owner.projectId), file));
    },
  });
  return {
    records,
    core: {
      projectInfo: createCoreProjectInfo(records),
      preferences: createCorePreferences({
        records,
        open: spaceFor,
        local: input.local,
        serial,
        measure,
        privateOwner: input.privateOwner,
      }),
    },
  };
};
