import type { OpenRecordsSpace } from "./file-reference-guard";

export const closeRecordSpaces = async (spaces: Map<string, OpenRecordsSpace>, projectId?: string) => {
  const entries = [...spaces].filter(([, entry]) => !projectId || entry.projectId === projectId);
  for (const [key] of entries) spaces.delete(key);
  const results = await Promise.allSettled(
    entries.map(async ([, entry]) => {
      const handle = await entry.promise.catch(() => undefined);
      if (!handle) return;
      const disposed = await Promise.allSettled(
        [...handle.disposers].map((dispose) => Promise.resolve().then(dispose)),
      );
      handle.disposers.clear();
      const failures = disposed.filter((result) => result.status === "rejected").map((result) => result.reason);
      try {
        await handle.store.durable();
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
