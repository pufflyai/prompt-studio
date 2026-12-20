import type { createSqliteCoreServices } from "pst-db/sqlite";
import type { createProjectWork } from "../project-work";
import {
  encodeProjectionCheckpoint,
  normalizeProjectionAddress,
  type ProjectionCheckpoint,
  ProjectionRecoveryError,
  type RecordProjectionAddress,
  recordProjectionId,
} from "./projection-checkpoint";
import { createProjectionFiles } from "./projection-files";

export {
  type ProjectionCheckpoint,
  ProjectionRecoveryError,
  type RecordProjectionAddress,
  recordProjectionId,
} from "./projection-checkpoint";

type Metadata = ReturnType<typeof createSqliteCoreServices>["projections"];
type Row = NonNullable<ReturnType<Metadata["get"]>>;

async function* projectionRows(
  metadata: Metadata,
  run: <T>(projectId: string, signal: AbortSignal | undefined, action: () => Promise<T>) => Promise<T>,
  projectId: string,
  pendingOnly: boolean,
  signal?: AbortSignal,
) {
  let after: { projectId: string; itemId: string } | undefined;
  while (true) {
    const rows = await run(projectId, signal, async () => metadata.page({ projectId, after, limit: 100, pendingOnly }));
    yield* rows;
    if (rows.length < 100) return;
    after = { projectId, itemId: rows.at(-1)!.item_id };
  }
}

/** Checkpoint ordering only. The physical-file owner must guard writes by its observed identity/hash. */
export const createRecordProjectionStore = (input: {
  metadata: Metadata;
  storageRoot: string;
  projectWork: ReturnType<typeof createProjectWork>;
}) => {
  const files = createProjectionFiles(input.storageRoot);
  const jobs = new Map<string, Promise<unknown>>();
  const activeJobs = new Set<Promise<unknown>>();
  let closed = false;
  const track = <T>(result: Promise<T>) => {
    activeJobs.add(result);
    const forget = () => activeJobs.delete(result);
    void result.then(forget, forget);
    return result;
  };
  const serialize = <T>(projectId: string, action: () => Promise<T>) => {
    const result = (jobs.get(projectId) ?? Promise.resolve()).catch(() => {}).then(action);
    jobs.set(projectId, result);
    const forget = () => {
      if (jobs.get(projectId) === result) jobs.delete(projectId);
    };
    void result.then(forget, forget);
    return result;
  };
  const run = <T>(projectId: string, signal: AbortSignal | undefined, action: (active: AbortSignal) => Promise<T>) => {
    if (closed) return Promise.reject(new Error("Projection store is closed"));
    return track(
      input.projectWork.run(
        projectId,
        (active) =>
          serialize(projectId, () => {
            active.throwIfAborted();
            return action(active);
          }),
        signal,
        { cancelOnFreeze: true },
      ),
    );
  };
  const rowFor = (address: RecordProjectionAddress) =>
    input.metadata.get(address.owner.projectId, recordProjectionId(address));
  const readRow = async (row: Row, address: RecordProjectionAddress) => {
    if (row.root !== address.root || row.path !== address.path || !row.baseline_sha256)
      throw new ProjectionRecoveryError("Projection source binding needs recovery");
    return {
      address: normalizeProjectionAddress(address),
      baseline: await files.read(address, row.baseline_sha256),
      pending: row.pending_sha256 ? await files.read(address, row.pending_sha256) : null,
    };
  };
  const put = (address: RecordProjectionAddress, baseline: string, pending: string | null) =>
    input.metadata.put({
      project_id: address.owner.projectId,
      item_id: recordProjectionId(address),
      path: address.path,
      root: address.root,
      baseline_sha256: baseline,
      pending_sha256: pending,
    });
  const prune = (address: RecordProjectionAddress, row: Row) =>
    files.prune(
      address,
      [row.baseline_sha256!, row.pending_sha256].filter((hash): hash is string => hash !== null),
    );
  const settle = async (
    address: RecordProjectionAddress,
    token: string,
    observed: string | null,
    cancel: boolean,
    signal: AbortSignal,
  ) => {
    const row = rowFor(address);
    if (!row || row.pending_sha256 !== token) return false;
    const saved = await readRow(row, address);
    const expected = cancel ? saved.baseline : saved.pending!;
    if (observed !== expected.contentSha256) return false;
    signal.throwIfAborted();
    const changed = put(address, cancel ? row.baseline_sha256! : token, null);
    await prune(address, changed);
    return true;
  };
  return {
    read(inputAddress: RecordProjectionAddress, signal?: AbortSignal) {
      const address = normalizeProjectionAddress(inputAddress);
      return run(address.owner.projectId, signal, async () => {
        const row = rowFor(address);
        return row ? readRow(row, address) : undefined;
      });
    },
    // A reconciled artifact has already been compared and installed by the physical file owner.
    recordInstalled(inputAddress: RecordProjectionAddress, checkpoint: ProjectionCheckpoint, signal?: AbortSignal) {
      const address = normalizeProjectionAddress(inputAddress);
      const encoded = encodeProjectionCheckpoint(address, checkpoint);
      return run(address.owner.projectId, signal, async (active) => {
        const current = rowFor(address);
        if (current) {
          const saved = await readRow(current, address);
          if (saved.pending || saved.baseline.generation !== checkpoint.generation)
            throw new ProjectionRecoveryError("Cannot replace another projection lifetime");
          if (saved.baseline.sha256 === encoded.sha256) return;
        }
        await files.write(address, encoded);
        active.throwIfAborted();
        await prune(address, put(address, encoded.sha256, null));
      });
    },
    async *paths(projectId: string, root: string, signal?: AbortSignal) {
      for await (const row of projectionRows(input.metadata, run, projectId, false, signal))
        if (row.root === root) yield row.path;
    },
    initialize(inputAddress: RecordProjectionAddress, initial: ProjectionCheckpoint, signal?: AbortSignal) {
      const address = normalizeProjectionAddress(inputAddress);
      const encoded = encodeProjectionCheckpoint(address, initial);
      return run(address.owner.projectId, signal, async (active) => {
        const existing = rowFor(address);
        if (existing) {
          const saved = await readRow(existing, address);
          if (saved.baseline.generation !== encoded.value.generation)
            throw new ProjectionRecoveryError("Projection source generation changed");
          return saved;
        }
        await files.write(address, encoded);
        active.throwIfAborted();
        const row = put(address, encoded.sha256, null);
        await prune(address, row);
        return readRow(row, address);
      });
    },
    begin(inputAddress: RecordProjectionAddress, checkpoint: ProjectionCheckpoint, signal?: AbortSignal) {
      const address = normalizeProjectionAddress(inputAddress);
      const encoded = encodeProjectionCheckpoint(address, checkpoint);
      return run(address.owner.projectId, signal, async (active) => {
        const row = rowFor(address);
        if (!row) throw new Error("Projection is not initialized");
        const saved = await readRow(row, address);
        if (saved.pending) {
          if (saved.pending.sha256 === encoded.sha256) return saved.pending;
          throw new ProjectionRecoveryError("A pending projection must be recovered before another write");
        }
        if (saved.baseline.generation !== encoded.value.generation)
          throw new ProjectionRecoveryError("Projection source generation changed");
        await files.write(address, encoded);
        active.throwIfAborted();
        const changed = put(address, row.baseline_sha256!, encoded.sha256);
        await prune(address, changed);
        return files.read(address, encoded.sha256);
      });
    },
    complete(
      inputAddress: RecordProjectionAddress,
      token: string,
      observedSha256: string | null,
      signal?: AbortSignal,
    ) {
      const address = normalizeProjectionAddress(inputAddress);
      return run(address.owner.projectId, signal, (active) => settle(address, token, observedSha256, false, active));
    },
    cancel(inputAddress: RecordProjectionAddress, token: string, observedSha256: string | null, signal?: AbortSignal) {
      const address = normalizeProjectionAddress(inputAddress);
      return run(address.owner.projectId, signal, (active) => settle(address, token, observedSha256, true, active));
    },
    recover(inputAddress: RecordProjectionAddress, observedSha256: string | null, signal?: AbortSignal) {
      const address = normalizeProjectionAddress(inputAddress);
      return run(address.owner.projectId, signal, async (active) => {
        const row = rowFor(address);
        if (!row) throw new Error("Projection is not initialized");
        if (!row.pending_sha256) return "unchanged" as const;
        const completed = await settle(address, row.pending_sha256, observedSha256, false, active);
        return completed ? ("completed" as const) : ("conflict" as const);
      });
    },
    async *pending(projectId: string, signal?: AbortSignal) {
      for await (const row of projectionRows(input.metadata, run, projectId, true, signal)) {
        const checkpoint = await run(projectId, signal, async () => {
          const current = input.metadata.get(projectId, row.item_id);
          if (!current?.pending_sha256 || !current.baseline_sha256) return undefined;
          return readRow(current, await files.address(projectId, row.item_id, current.baseline_sha256));
        });
        if (checkpoint) yield checkpoint;
      }
    },
    repairProject(projectId: string, signal?: AbortSignal) {
      return run(projectId, signal, async (active) => {
        for await (const itemId of files.copies(projectId)) {
          active.throwIfAborted();
          const row = input.metadata.get(projectId, itemId);
          if (!row) await files.removeCopy(projectId, itemId);
          else {
            if (!row.baseline_sha256) throw new ProjectionRecoveryError("Projection baseline needs recovery");
            const address = await files.address(projectId, itemId, row.baseline_sha256);
            await readRow(row, address);
            await prune(address, row);
          }
        }
      });
    },
    remove(inputAddress: RecordProjectionAddress, signal?: AbortSignal) {
      const address = normalizeProjectionAddress(inputAddress);
      return run(address.owner.projectId, signal, async (active) => {
        active.throwIfAborted();
        input.metadata.remove(address.owner.projectId, recordProjectionId(address));
        await files.removeCopy(address.owner.projectId, recordProjectionId(address));
      });
    },
    async removeProject(projectId: string) {
      if (closed) throw new Error("Projection store is closed");
      if (!input.projectWork.blocked(projectId))
        throw new Error("Freeze the project before removing projection checkpoints");
      await track(
        serialize(projectId, async () => {
          input.metadata.removeProject(projectId);
          await files.removeProject(projectId);
        }),
      );
    },
    async close() {
      closed = true;
      const results = await Promise.allSettled(activeJobs);
      const failures = results.filter((result) => result.status === "rejected").map((result) => result.reason);
      if (failures.length) throw new AggregateError(failures, "Projection cleanup failed");
    },
  };
};
