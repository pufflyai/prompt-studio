import type { CommandContext } from "@pstdio/sdk/extensions";
import { ownsGateway } from "./outbound";
import { describeConnection, installed, providerOf } from "./providers";
import { type Connection, readConnection } from "./store";

const heartbeatMs = 15_000;
const stallMs = 5 * 60_000;

export const monitorGateway = (ctx: CommandContext, running: Connection, workerId: string, revision: string) => {
  const controller = new AbortController();
  const { signal } = controller;
  const ended = Promise.withResolvers<void>();
  let reason = "worker_failed";
  let phase = "gateway";
  let lastProgress = Date.now();
  let nextHeartbeat = 0;
  let checking: Promise<boolean> | undefined;
  const stop = (cause: string) => {
    if (!signal.aborted) {
      reason = cause;
      controller.abort();
      ended.resolve();
    }
    return false;
  };
  const cancel = () => stop("cancelled");
  ctx.signal.addEventListener("abort", cancel, { once: true });
  if (ctx.signal.aborted) cancel();

  const check = async (background: boolean) => {
    if (background) {
      const current = await readConnection(ctx.storage, running.teamId);
      if (signal.aborted || !ownsGateway(current.value, running)) return stop("ownership_changed");
    }
    nextHeartbeat = Date.now() + heartbeatMs;
    const current = await describeConnection(ctx, running, "status").catch(() => null);
    if (!(await installed(ctx, providerOf(running.teamId), revision))) return stop("provider_unavailable");
    if (current?.info.health !== "verified") return stop("gateway_unavailable");
    if (current.info.workerId !== workerId) return stop("gateway_replaced");
    return !signal.aborted;
  };
  const active = async (idle: boolean | "heartbeat" = false) => {
    if (signal.aborted) return false;
    if (checking) return checking;
    if (idle && Date.now() < nextHeartbeat) return true;
    checking = check(idle === "heartbeat").finally(() => {
      checking = undefined;
    });
    return checking;
  };

  // Renew the lease during slow downloads. A successful heartbeat says nothing about queue progress.
  const heartbeat = setInterval(() => {
    if (Date.now() - lastProgress >= stallMs) return stop("stalled");
    void active("heartbeat").catch(() => stop("heartbeat_failed"));
  }, heartbeatMs);

  return {
    active,
    signal,
    ended: ended.promise,
    progress(step: string) {
      signal.throwIfAborted();
      phase = step;
      lastProgress = Date.now();
    },
    close() {
      clearInterval(heartbeat);
      ctx.signal.removeEventListener("abort", cancel);
      stop(reason);
      const fields = {
        runId: running.runId,
        generation: running.generation,
        reason,
        phase,
        idleMs: Date.now() - lastProgress,
      };
      if (reason === "cancelled") ctx.logger.info("Channel outbound worker exited.", fields);
      else ctx.logger.warn("Channel outbound worker exited.", fields);
      return reason;
    },
    ownershipLost: () => stop("ownership_changed"),
  };
};
