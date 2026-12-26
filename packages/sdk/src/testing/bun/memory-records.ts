import { createStorageId, createStorageMigration } from "pst-api-contracts";
import { type RecordsContextData, recordsContextData } from "pst-api-contracts/extension-host";
import type {
  RecordKindDeclarations,
  RecordOutcome,
  RecordReadModelBundle,
  Records,
  RecordsStorageApi,
} from "pst-api-contracts/extension-kernel";
import { between, LocalOrderer, openStore, Replica, type SaveOutcome } from "pstdio-records";
import { LocalObservations } from "pstdio-records/local-observations";
import { assertQueryShape } from "pstdio-records/query-shape";
import { createMemoryAssets } from "../memory-assets";
import { createMemoryFiles } from "./memory-files";
import type { MemoryRecordModelInputs } from "./memory-read-model-input-types";
import { createMemoryRecordModels } from "./memory-read-models";
import { pairDevices } from "./memory-record-devices";
import { createMemoryRecordCommit } from "./memory-records-commit";
import { createMemoryRecordReads } from "./memory-records-reads";
import { memoryFingerprint, memorySchema } from "./memory-records-values";
import { createMemoryRecordWatch } from "./memory-records-watch";

export interface MemoryRecordsOptions {
  kinds: RecordKindDeclarations;
  projectId?: string;
  ownerId?: string;
  deviceId?: string;
  runId?: string;
  /** Immutable owner-relative declarations; the default is an admitted empty catalog. */
  readModels?: readonly RecordReadModelBundle[];
  /** Required when a declared input reads settings; values never come from fabricated defaults. */
  modelInputs?: MemoryRecordModelInputs;
}
export interface MemoryRecordsFixture {
  records: Records;
  storage: RecordsStorageApi;
  /** Apply the same owner-local check as the host when testing session admission. */
  checkSubmission(guard: { recordId: string; revision: string }): boolean;
  close(): Promise<void>;
}

/** Bun-only fixture: the production Replica over independent :memory: SQLite and LocalOrderer. */
export const createMemoryRecords = (options: MemoryRecordsOptions) => openMemoryRecords(options, false).fixture;
const openMemoryRecords = (options: MemoryRecordsOptions, joined: boolean) => {
  const kinds = structuredClone(options.kinds);
  const definitions = structuredClone(options.readModels ?? []);
  const owner = options.ownerId ?? "test.extension",
    device = options.deviceId ?? crypto.randomUUID();
  const projectId = options.projectId ?? "proj-1";
  const namespace = JSON.stringify([projectId, "project", null]);
  const scope = `${namespace}:${owner}`,
    instance = crypto.randomUUID();
  const schema = { ...memorySchema(owner, kinds), "core/migration": {} };
  const store = openStore({ path: ":memory:", schema });
  const replica = new Replica({ store, device, schema });
  if (joined) replica.markJoined();
  else replica.orderer = new LocalOrderer();
  const assets = createMemoryAssets(),
    files = createMemoryFiles();
  let closed = false,
    tail = Promise.resolve(),
    migrations = Promise.resolve(),
    positionCounter = 0;
  let closeJob: Promise<void> | undefined;
  const stops = new Set<() => void>();
  const observations = new LocalObservations();
  const ready = async () => {
    if (closed) throw new Error("Memory Records are closed");
    await store.durable();
    if (closed) throw new Error("Memory Records are closed");
  };
  const serial = <T>(run: () => Promise<T>) => {
    const result = tail.then(run);
    tail = result.then(
      () => {},
      () => {},
    );
    return result;
  };
  const operation = (id: string) => {
    if (typeof id !== "string" || !id) throw new Error("Operation ID must be nonempty text");
    return `${device}:operation:${memoryFingerprint([owner, id])}`;
  };
  const successfulOutcome = (operationId: string, result: SaveOutcome): RecordOutcome => {
    if (!joined) return { operationId, state: "saved-locally" };
    const dropped = result.dropped?.map((path) => ({ ...path, id: local(path.id) }));
    return { operationId, state: "synced", ...(dropped?.length && { dropped }) };
  };
  const outcome = (operationId: string) => {
    const stored = store.outcome(operation(operationId));
    if (!stored || stored.status === "unconfirmed") return undefined;
    if (stored.status === "authored") return { operationId, state: "offline" } satisfies RecordOutcome;
    const result = stored.detail as SaveOutcome;
    return result.status === "refused"
      ? ({
          operationId,
          state: "refused",
          conflicts: (result.conflicts ?? []).map((path) => ({ ...path, id: local(path.id) })),
        } satisfies RecordOutcome)
      : successfulOutcome(operationId, result);
  };
  const { qualified, local, observed, view, kindName, query, at } = createMemoryRecordReads({
    owner,
    scope,
    instance,
    kinds,
    store,
    observations,
    ready,
  });
  const models = createMemoryRecordModels({
    projectId,
    store,
    owner,
    definitions,
    inputs: options.modelInputs,
    ready,
    observe: at,
    qualified,
    local,
    kindName,
  });
  const guardConflicts = (guards: { id: string; at: string | null }[] | undefined) =>
    observations.guardConflicts(guards, {
      owner,
      qualify: qualified,
      read: (id) => store.liveRevision(id),
      observe: (token) => observed(token)!,
    });
  const records: Records = {
    projectId,
    readModels: models.api,
    ids: {
      create: createStorageId,
      derive(key) {
        if (!options.runId) throw new Error("ids.derive requires a run context");
        if (typeof key === "number" && !Number.isFinite(key)) throw new Error("Invalid derived ID key");
        return createStorageMigration([scope, options.runId]).id(JSON.stringify(key));
      },
    },
    positions: { between: (before, after) => between(before, after, device, ++positionCounter) },
    async get(id) {
      await ready();
      return view(store.get(qualified(id)));
    },
    async deletion(id) {
      await ready();
      return store.deletion(qualified(id));
    },
    async getMany(ids) {
      await ready();
      if (!Array.isArray(ids) || ids.length > 100) throw new Error("getMany accepts at most 100 IDs");
      return ids.map((id) => view(store.get(qualified(id))));
    },
    query,
    async count(input) {
      await ready();
      const kind = kindName(input.kind);
      assertQueryShape(store.schema[kind]!, input);
      const where = { ...input.where };
      if (typeof where.id === "string") where.id = qualified(where.id);
      return store.countMatching({ ...input, kind, where });
    },
    async refs(id, input) {
      await ready();
      return store
        .refs(qualified(id), input.dir, input.limit, input.role, owner)
        .map((row) => ({ ...row, src: local(row.src), dst: local(row.dst) }));
    },
    commit: createMemoryRecordCommit({
      replica,
      device,
      owner,
      kinds,
      assets,
      observations,
      ready,
      serial,
      operation,
      guardConflicts,
      observed,
      outcome,
    }),
    async outcome(id) {
      await ready();
      return outcome(id);
    },
    watch: createMemoryRecordWatch({ replica, owner, query, isClosed: () => closed, stops }),
    async canMigrate() {
      await ready();
      return true;
    },
    migrate(version, run) {
      const result = migrations.then(async () => {
        await ready();
        if (!Number.isSafeInteger(version) || version < 0) throw new Error("Invalid migration version");
        const id = `core:migration:${owner}`,
          previous = Number(store.get(id)?.val.version ?? 0);
        if (previous > version) throw new Error("Cannot downgrade extension data to an older migration version");
        if (previous === version) return;
        await run(previous, createStorageMigration([namespace, owner, version]));
        await ready();
        replica.saveValue(id, "core/migration", { owner, version });
        await store.durable();
      });
      migrations = result.catch(() => {});
      return result;
    },
  };
  Object.defineProperty(records, recordsContextData, {
    value: {
      namespace: [namespace, owner],
      deriveNamespace: options.runId ? [scope, options.runId] : undefined,
      positionDevice: device,
    } satisfies RecordsContextData,
  });
  const fixture: MemoryRecordsFixture = {
    records,
    storage: { records, assets, files },
    checkSubmission({ recordId, revision }) {
      if (closed || !revision) return false;
      try {
        return !guardConflicts([{ id: recordId, at: revision }]).length;
      } catch {
        return false;
      }
    },
    close() {
      if (closeJob) return closeJob;
      closed = true;
      for (const stop of stops) stop();
      const closingModels = models.close();
      closeJob = (async () => {
        const failures = (await Promise.allSettled([tail, migrations, closingModels])).flatMap((result) =>
          result.status === "rejected" ? [result.reason] : [],
        );
        try {
          await store.durable();
        } catch (error) {
          failures.push(error);
        }
        try {
          store.close();
        } catch (error) {
          failures.push(error);
        }
        if (failures.length) throw new AggregateError(failures, "Memory Records cleanup failed");
      })();
      return closeJob;
    },
  };
  return { fixture, replica, ready };
};

/** Two initially offline SQLite devices. merge orders the first device's pending
 * saves before the second's. File and asset transfers are outside this fixture. */
export const createMemoryRecordDevices = (options: Omit<MemoryRecordsOptions, "deviceId">) => {
  const open = () => openMemoryRecords({ ...options, deviceId: crypto.randomUUID() }, true);
  return pairDevices(open);
};
