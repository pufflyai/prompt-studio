import type { CommandContext } from "@pstdio/sdk/extensions";

// A command worker can die during inference. Allow the next event to recover its lease after
// the 15-minute Hermes turn deadline plus the time needed to finish Planner calls.
type WakeLease = { owner: string; expiresAt: number; pending: boolean };

type WakeContext = Pick<CommandContext, "storage" | "invocationId" | "signal">;
const key = "active";
const leaseDuration = 20 * 60_000;
const work = (ctx: Pick<WakeContext, "storage">) => ctx.storage.collection<WakeLease>("supervision-work");

export async function markRunningWakePending(ctx: Pick<WakeContext, "storage"> & { signal?: AbortSignal }) {
  const leases = work(ctx);
  for (;;) {
    ctx.signal?.throwIfAborted();
    const seen = await leases.read(key);
    if (!seen || seen.value.expiresAt <= Date.now()) return false;
    if (seen.value.pending || (await leases.updateIfUnchanged(key, seen.revision, { ...seen.value, pending: true })))
      return true;
  }
}

export async function coalesceWake<T>(ctx: WakeContext, check: () => Promise<T>) {
  const leases = work(ctx);
  const mine = () => ({ owner: ctx.invocationId, expiresAt: Date.now() + leaseDuration, pending: false });
  while (!(await leases.createIfAbsent(key, mine()))) {
    if (await markRunningWakePending(ctx)) return { state: "queued" };
    const expired = await leases.read(key);
    if (
      expired &&
      expired.value.expiresAt <= Date.now() &&
      (await leases.updateIfUnchanged(key, expired.revision, mine()))
    )
      break;
  }
  for (;;) {
    ctx.signal.throwIfAborted();
    // Finish the lease transition even if this turn fails. A pending event still gets a fresh check.
    const result = await check().then(
      (value) => ({ ok: true as const, value }),
      (error) => ({ ok: false as const, error }),
    );
    if (await consumePending()) continue;
    if (!result.ok) throw result.error;
    return result.value;
  }

  async function consumePending() {
    for (;;) {
      const current = await leases.read(key);
      if (current?.value.owner !== ctx.invocationId) return false;
      if (current.value.pending) {
        if (await leases.updateIfUnchanged(key, current.revision, mine())) return true;
      } else if (await leases.deleteIfValue(key, current.value)) return false;
    }
  }
}
