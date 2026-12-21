import type { RecordReadModels } from "pst-api-contracts/extension-kernel";
import type { RecordsOwner } from "./types";

// Share the budget across invocations and private spaces. A burst can wait for
// another turn, but cannot grow the writer queue or take another owner's slots.
const limits = { read: 64, write: 8, watch: 64 };
type Slot = keyof typeof limits;
type Usage = Record<Slot, number> & { starts: number; turn?: Promise<void> };
export const recordsBusy = () => Object.assign(new Error("Records busy"), { code: "records_busy" });

export const createRecordAdmission = () => {
  const active = new Map<string, Usage>();
  return ({ projectId, ownerId, signal }: RecordsOwner) => {
    const key = JSON.stringify([projectId, ownerId]);
    const release = (usage: Usage) => {
      if (!usage.turn && !usage.read && !usage.write && !usage.watch) active.delete(key);
    };
    const acquire = (slot: Slot) => {
      signal?.throwIfAborted();
      const usage: Usage = active.get(key) ?? { read: 0, write: 0, watch: 0, starts: 0 };
      if (usage[slot] >= limits[slot]) throw recordsBusy();
      active.set(key, usage);
      usage[slot]++;
      return usage;
    };
    const run = <Args extends unknown[], T>(slot: "read" | "write", work: (...args: Args) => Promise<T>) => {
      if (ownerId === "core") return work;
      return async (...args: Args) => {
        const usage = acquire(slot);
        try {
          // Keep writes in arrival order in the existing project lifecycle.
          // Yield between small groups of reads, even for sequential await loops.
          if (slot === "read") {
            while (usage.turn && usage.starts >= 8) {
              await usage.turn;
              signal?.throwIfAborted();
            }
            usage.starts++;
            usage.turn ??= new Promise<void>((resolve) =>
              setImmediate(() => {
                usage.starts = 0;
                usage.turn = undefined;
                release(usage);
                resolve();
              }),
            );
          }
          return await work(...args);
        } finally {
          usage[slot]--;
          release(usage);
        }
      };
    };
    const watch = () => {
      if (ownerId === "core") return () => {};
      const usage = acquire("watch");
      return () => {
        usage.watch--;
        release(usage);
      };
    };
    const models = (api: RecordReadModels): RecordReadModels => ({
      prepare: run("read", api.prepare),
      select: run("read", api.select),
      summarize: run("read", api.summarize),
      project: run("read", api.project),
      validate: run("read", api.validate),
      watch(...args) {
        const release = watch();
        try {
          const subscription = api.watch(...args);
          void subscription.closed.then(release, release);
          return subscription;
        } catch (error) {
          release();
          throw error;
        }
      },
    });
    return { run, watch, models };
  };
};

export type RecordAdmission = ReturnType<ReturnType<typeof createRecordAdmission>>;
