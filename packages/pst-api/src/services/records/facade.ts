import { createStorageId, createStorageMigration } from "pst-api-contracts";
import { type RecordsContextData, recordsContextData } from "pst-api-contracts/extension-host";
import type {
  ExtensionAssetsApi,
  RecordCommit,
  RecordOutcome,
  Records,
  RecordView,
  RecordWindowQuery,
} from "pst-api-contracts/extension-kernel";
import type { RecordState, SaveOutcome } from "pstdio-records";
import { assetsInEdits } from "./asset-references";
import { authorChanges } from "./author";
import { planEdits, rewriteRefs } from "./edits";
import { assertUnchangedRecordReferences } from "./file-references";
import {
  decodeCursor,
  encodeCursor,
  kindName,
  localId,
  localObservation,
  observedBase,
  operationId,
  ownerKey,
  position,
  recordId,
  requestHash,
} from "./identity";
import { localGuardConflicts } from "./local-guards";
import { assertQueryShape } from "./query-shape";
import type { SpaceHandle } from "./service";
import { awaitsRelay } from "./space-file";
import type { RecordsOwner } from "./types";
import { createRecordWatcher } from "./watch";

const operationReceipt = (space: SpaceHandle, operation: string, scoped: string) => {
  const current = space.replica.admission(scoped);
  if (current) return current.fingerprint.startsWith("legacy:") ? undefined : { id: scoped, admission: current };
  const imported = space.replica.admission(operation);
  if (imported?.fingerprint === `legacy:${scoped}`) return { id: operation, admission: imported };
};

const replayOperation = (space: SpaceHandle, id: string, hash: string, read: () => RecordOutcome | undefined) => {
  const admitted = space.replica.admission(id);
  if (!admitted) return undefined;
  if (admitted.fingerprint !== hash) throw new Error("operation_id_reused");
  const previous = read();
  if (!previous) throw new Error("operation_outcome_unknown");
  return previous;
};

export const createOwnerRecords = (input: {
  owner: RecordsOwner;
  deviceId: string;
  space: () => Promise<SpaceHandle>;
  assets: ExtensionAssetsApi;
  serial: <T>(key: string, run: () => Promise<T>) => Promise<T>;
  migrate: Records["migrate"];
  positions: Records["positions"];
  readModels: Records["readModels"];
}) => {
  const { ownerId, signal } = input.owner;
  const key = `${ownerKey(input.owner)}:${ownerId}`;
  const ready = async () => {
    signal?.throwIfAborted();
    const space = await input.space();
    await space.store.durable();
    signal?.throwIfAborted();
    return space;
  };
  const view = (space: SpaceHandle, row: RecordState | undefined) => {
    if (!row || row.vdeleted || !row.kind.startsWith(`${ownerId}/`)) return undefined;
    const result: RecordView = {
      id: localId(ownerId, row.id),
      kind: row.kind.slice(ownerId.length + 1),
      value: rewriteRefs(row.val, space.store.schema[row.kind]?.refs, ownerId, false),
      rev: row.rev,
      at: position(key, space.store.meta(), space.local.snapshot()),
    };
    return result;
  };
  const result = (space: SpaceHandle, operation: string) => {
    const receipt = operationReceipt(space, operation, operationId(input.deviceId, ownerId, operation));
    if (!receipt) return undefined;
    const { id, admission } = receipt;
    const stored = space.store.outcome(id);
    if (!stored || stored.status === "unconfirmed") return undefined;
    if (stored.status === "authored") {
      const meta = space.store.meta();
      const state = !space.replica.online && awaitsRelay(meta) ? "offline" : "waiting-to-sync";
      return { operationId: operation, state } satisfies RecordOutcome;
    }
    const outcome = stored.detail as SaveOutcome;
    const localOnly = (admission.result as { localOnly?: boolean } | undefined)?.localOnly;
    if (outcome.status === "refused")
      return {
        operationId: operation,
        state: "refused",
        conflicts: (outcome.conflicts ?? []).map((path) => ({ ...path, id: localId(ownerId, path.id) })),
      } satisfies RecordOutcome;
    if (outcome.status !== "synced") return undefined;
    if (localOnly) return { operationId: operation, state: "saved-locally" } satisfies RecordOutcome;
    return {
      operationId: operation,
      state: "synced",
      ...(outcome.dropped?.length && {
        dropped: outcome.dropped.map((path) => ({ ...path, id: localId(ownerId, path.id) })),
      }),
    } satisfies RecordOutcome;
  };
  const query = async (q: RecordWindowQuery) => {
    const space = await ready();
    const kind = kindName(ownerId, q.kind);
    if (!space.store.schema[kind]) throw new Error(`Undeclared record kind: ${q.kind}`);
    assertQueryShape(space.store.schema[kind]!, q);
    const where = { ...q.where };
    if (typeof where.id === "string") where.id = recordId(ownerId, where.id);
    const page = space.store.query({ ...q, kind, where, after: decodeCursor(input.owner, q) });
    return {
      rows: page.rows.map(
        (row) => view(space, { ...row, kind, val: row.val, canon: null, stamps: {}, deleted: false, vdeleted: false })!,
      ),
      next: encodeCursor(input.owner, q, page.next),
      at: position(key, space.store.meta(), space.local.snapshot()),
      ...(page.total !== undefined && { total: page.total }),
    };
  };
  const commit = async (request: RecordCommit) => {
    const owned = structuredClone(request);
    const hash = requestHash(owned);
    return input.serial("commit", async () => {
      const space = await ready();
      const id = operationId(input.deviceId, ownerId, owned.operationId);
      const previous = replayOperation(space, id, hash, () => result(space, owned.operationId));
      if (previous) return previous;
      // The released edit encoded different fields. Replaying a v2 request
      // under its old operation ID could apply a user's change a second time.
      if (space.replica.admission(owned.operationId)?.fingerprint === `legacy:${id}`)
        throw new Error("operation_id_reused");
      if (!Array.isArray(owned.edits)) throw new Error("Record edits must be an array");
      await input.assets.verifyComplete(assetsInEdits(owned.edits));
      signal?.throwIfAborted();
      const plan = planEdits(space, ownerId, owned.edits);
      const { changes } = plan;
      if (input.owner.linksReadOnly) assertUnchangedRecordReferences(space.store, changes);
      const base = observedBase(owned.observed, key, space.store.meta());
      const admission = { ownerId, fingerprint: hash, result: { localOnly: !!space.replica.orderer?.immediate } };
      const conflicts =
        owned.conditional && owned.observed ? space.local.conflicts(localObservation(owned.observed), changes) : [];
      conflicts.push(...localGuardConflicts(space, ownerId, key, owned.localGuards));
      if (conflicts.length) {
        space.store.commit({
          outcomes: [
            {
              save: id,
              status: "refused",
              detail: {
                status: "refused",
                conflicts,
                admission,
                save: {
                  id,
                  device: input.deviceId,
                  base: base ?? space.store.meta().appliedPos,
                  conditional: true,
                  changes,
                  at: Date.now(),
                },
              },
            },
          ],
        });
        await space.store.durable();
        return result(space, owned.operationId)!;
      }
      // A stale conditional edit reports the overlap without submitting its changes.
      authorChanges(space, plan.authorized(), {
        id,
        conditional: owned.conditional,
        base,
        admission,
      });
      await space.store.durable();
      return result(space, owned.operationId)!;
    });
  };
  const api: Records = {
    projectId: input.owner.projectId,
    readModels: input.readModels,
    ids: {
      create: createStorageId,
      derive(n) {
        if (!input.owner.runId) throw new Error("ids.derive requires a run context");
        if (typeof n === "number" && !Number.isFinite(n)) throw new Error("Invalid derived ID key");
        return createStorageMigration([key, input.owner.runId]).id(JSON.stringify(n));
      },
    },
    positions: input.positions,
    async get(id) {
      const space = await ready();
      return view(space, space.store.get(recordId(ownerId, id)));
    },
    async deletion(id) {
      const space = await ready();
      return space.store.deletion(recordId(ownerId, id));
    },
    async getMany(ids) {
      if (!Array.isArray(ids) || ids.length > 100) throw new Error("getMany accepts at most100 IDs");
      const space = await ready();
      return ids.map((id) => view(space, space.store.get(recordId(ownerId, id))));
    },
    query,
    async count(q) {
      const space = await ready();
      const kind = kindName(ownerId, q.kind);
      if (!space.store.schema[kind]) throw new Error(`Undeclared record kind: ${q.kind}`);
      assertQueryShape(space.store.schema[kind]!, q);
      const where = { ...q.where };
      if (typeof where.id === "string") where.id = recordId(ownerId, where.id);
      return space.store.countMatching({ ...q, kind, where });
    },
    async refs(id, options) {
      const space = await ready();
      return space.store
        .refs(recordId(ownerId, id), options.dir, options.limit, options.role, ownerId)
        .map((row) => ({ ...row, src: localId(ownerId, row.src), dst: localId(ownerId, row.dst) }));
    },
    commit,
    async outcome(id) {
      return result(await ready(), id);
    },
    watch: createRecordWatcher({ ownerId, signal, ready, query }),
    canMigrate: async () => true,
    migrate: input.migrate,
  };
  Object.defineProperty(api, recordsContextData, {
    value: {
      namespace: [ownerKey(input.owner), ownerId],
      deriveNamespace: input.owner.runId ? [key, input.owner.runId] : undefined,
      positionDevice: input.deviceId,
    } satisfies RecordsContextData,
  });
  return api;
};
