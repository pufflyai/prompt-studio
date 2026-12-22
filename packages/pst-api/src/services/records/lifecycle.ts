import type { createAssetTransferOperations } from "../asset-transfer-operations";
import type { OpenRecordsSpace } from "./file-reference-guard";
import type { SpaceHandle } from "./service";

type AssetCleanup = (entry: OpenRecordsSpace, handle: SpaceHandle) => Promise<unknown>;

export const serializeRecordWork = <T>(locks: Map<string, Promise<void>>, key: string, run: () => Promise<T>) => {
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

export const drainRecordSpaces = async (input: {
  spaces: Map<string, OpenRecordsSpace>;
  locks: Map<string, Promise<void>>;
  operations: ReturnType<typeof createAssetTransferOperations>;
  projectId?: string;
  cleanAssets?: AssetCleanup;
}) => {
  const failures: unknown[] = [];
  const collect = async (work: Promise<unknown>[]) => {
    for (const result of await Promise.allSettled(work)) if (result.status === "rejected") failures.push(result.reason);
  };
  const entries = [...input.spaces.values()].filter((entry) => !input.projectId || entry.projectId === input.projectId);
  await collect(entries.map(async (entry) => (await entry.promise.catch(() => undefined))?.connection?.disconnect()));
  await collect([
    input.projectId
      ? input.operations.interruptProject(input.projectId, new Error("Records project is closing"))
      : input.operations.close(),
  ]);
  await collect(
    [...input.locks]
      .filter(([key]) => !input.projectId || key.startsWith(`${input.projectId}\0`))
      .map(([, tail]) => tail),
  );
  await collect([closeRecordSpaces(input.spaces, input.projectId, failures.length ? undefined : input.cleanAssets)]);
  if (failures.length) throw new AggregateError(failures, "Records operations cleanup failed");
};

export const closeRecordSpaces = async (
  spaces: Map<string, OpenRecordsSpace>,
  projectId?: string,
  cleanAssets?: AssetCleanup,
) => {
  const entries = [...spaces].filter(([, entry]) => !projectId || entry.projectId === projectId);
  for (const [key] of entries) spaces.delete(key);
  const drained = await Promise.all(
    entries.map(async ([, entry]) => {
      const handle = await entry.promise.catch(() => undefined);
      if (!handle) return;
      const disposed = await Promise.allSettled(
        [...handle.disposers].map((dispose) => Promise.resolve().then(dispose)),
      );
      handle.disposers.clear();
      const failures = disposed.filter((result) => result.status === "rejected").map((result) => result.reason);
      return { entry, handle, failures };
    }),
  );
  // A consumer in one space may still borrow another selected space while disposing.
  const results = await Promise.allSettled(
    drained.map(async (current) => {
      if (!current) return;
      const { entry, handle, failures } = current;
      try {
        await handle.store.durable();
        if (!failures.length) await cleanAssets?.(entry, handle);
      } catch (error) {
        failures.push(error);
      }
      try {
        handle.store.close();
      } catch (error) {
        failures.push(error);
      }
      if (failures.length) throw new AggregateError(failures, "Records space cleanup failed");
    }),
  );
  const failures = results.filter((result) => result.status === "rejected").map((result) => result.reason);
  if (failures.length) throw new AggregateError(failures, "Records cleanup failed");
};
