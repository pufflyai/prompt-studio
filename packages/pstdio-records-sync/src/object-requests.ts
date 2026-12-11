interface Slot {
  active: number;
  waiting: { resolve: () => void; reject: (error: unknown) => void; signal: AbortSignal; abort: () => void }[];
}
const pools = new Map<string, Slot>();

/** One connection budget per relay origin, shared by every space replica. */
export const withObjectSlot = async <T>(origin: string, signal: AbortSignal, work: () => Promise<T>) => {
  signal.throwIfAborted();
  const key = new URL(origin).origin;
  let slot = pools.get(key);
  if (!slot) {
    slot = { active: 0, waiting: [] };
    pools.set(key, slot);
  }
  const pool = slot;
  if (pool.active >= 16)
    await new Promise<void>((resolve, reject) => {
      const waiter = { resolve, reject, signal, abort: () => {} };
      waiter.abort = () => {
        const index = pool.waiting.indexOf(waiter);
        if (index >= 0) pool.waiting.splice(index, 1);
        reject(signal.reason);
      };
      pool.waiting.push(waiter);
      signal.addEventListener("abort", waiter.abort, { once: true });
    });
  else pool.active++;
  try {
    signal.throwIfAborted();
    return await work();
  } finally {
    const next = pool.waiting.shift();
    if (next) {
      next.signal.removeEventListener("abort", next.abort);
      next.resolve();
    } else pool.active--;
    if (!pool.active && !pool.waiting.length) pools.delete(key);
  }
};
