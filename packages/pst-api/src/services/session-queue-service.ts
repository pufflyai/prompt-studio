import type { createSessionQueueEntriesDBService } from "pstdio-db";
import type { createSessionQueueEntriesDBService as createSqliteQueue } from "pstdio-db/sqlite";

type LegacyQueue = ReturnType<typeof createSessionQueueEntriesDBService>;
type Queue = ReturnType<typeof createSqliteQueue>;

/** All API queue mutations publish the owning session after their transaction commits. */
export const createSessionQueueService = <T extends Queue | LegacyQueue>(
  raw: T,
  touch: (sessionId: string) => Promise<unknown>,
) => {
  const pending = new Map<string, Promise<void>>();
  const notify = (sessionId: string) => {
    const existing = pending.get(sessionId);
    if (existing) return existing;
    const next = Promise.resolve().then(async () => {
      pending.delete(sessionId);
      await touch(sessionId);
    });
    pending.set(sessionId, next);
    return next;
  };
  const notifyRow = async <T extends { session_id: string } | null | undefined>(result: T) => {
    if (result) await notify(result.session_id);
    return result;
  };
  const wrapped = {
    hasEntries: async (id) => raw.hasEntries(id),
    get: async (position) => raw.get(position),
    listPending: async () => raw.listPending(),
    listPendingBySession: async (id) => raw.listPendingBySession(id),
    listUndispatchedBySession: async (id) => raw.listUndispatchedBySession(id),
    listUndispatched: async () => raw.listUndispatched(),
    listDispatchStarted: async () => raw.listDispatchStarted(),
    listSteeringDeliveries: async (id) => raw.listSteeringDeliveries(id),
    create: async (...args) => notifyRow(await raw.create(...args)),
    createSteeringDelivery: async (...args) => notifyRow(await raw.createSteeringDelivery(...args)),
    createDispatchStarted: async (...args) => notifyRow(await raw.createDispatchStarted(...args)),
    claimSteering: async (...args) => notifyRow(await raw.claimSteering(...args)),
    releaseSteering: async (...args) => notifyRow(await raw.releaseSteering(...args)),
    movePending: async (...args) => notifyRow(await raw.movePending(...args)),
    combinePending: async (...args) => notifyRow(await raw.combinePending(...args)),
    updatePending: async (...args) => notifyRow(await raw.updatePending(...args)),
    markDispatchStarted: async (...args) => notifyRow(await raw.markDispatchStarted(...args)),
    swapPending: async (...args) => {
      const first = await raw.get(args[0]);
      const second = await raw.get(args[2]);
      const swapped = await raw.swapPending(...args);
      if (swapped)
        await Promise.all(
          [...new Set([first?.session_id, second?.session_id])].map((id) => (id ? notify(id) : undefined)),
        );
      return swapped;
    },
    remove: async (position) => {
      const entry = await raw.get(position);
      await raw.remove(position);
      if (entry) await notify(entry.session_id);
    },
    removePending: async (position, revision) => {
      const entry = await raw.get(position);
      const removed = await raw.removePending(position, revision);
      if (removed && entry) await notify(entry.session_id);
      return removed;
    },
    removeBySession: async (sessionId) => {
      await raw.removeBySession(sessionId);
      await notify(sessionId);
    },
  } satisfies Partial<Queue>;
  return Object.assign({}, raw, wrapped);
};
