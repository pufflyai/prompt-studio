import type { CommandContext } from "@pstdio/sdk/extensions";

// A command worker can die during inference. Allow the next event to recover its lease after
// the 15-minute Hermes turn deadline plus the time needed to finish Planner calls.
type WakeLease = { owner: string; expiresAt: number; pending: boolean };

export async function coalesceWake<T>(ctx: CommandContext, check: () => Promise<T>, followUp: () => Promise<unknown>) {
  const leases = ctx.storage.collection<WakeLease>("supervision-work");
  const key = "active";
  const mine = { owner: ctx.invocationId, expiresAt: Date.now() + 20 * 60_000, pending: false };
  if (!(await acquire())) return { state: "queued" };
  try {
    return await check();
  } finally {
    for (;;) {
      const current = await leases.read(key);
      if (current?.value.owner !== mine.owner) break;
      if (await leases.deleteIfValue(key, current.value)) {
        if (current.value.pending) await followUp();
        break;
      }
    }
  }

  async function acquire() {
    for (;;) {
      ctx.signal.throwIfAborted();
      const seen = await leases.read(key);
      if (!seen) {
        if (await leases.createIfAbsent(key, mine)) return true;
      } else if (seen.value.expiresAt <= Date.now()) {
        if (await leases.updateIfUnchanged(key, seen.revision, mine)) return true;
      } else if (
        seen.value.pending ||
        (await leases.updateIfUnchanged(key, seen.revision, { ...seen.value, pending: true }))
      ) {
        return false;
      }
    }
  }
}
