import type { CommandContext } from "@pstdio/sdk/extensions";
import type { Delivery, DeliveryAuthorization } from "./delivery";
import { ownsGateway } from "./outbound";
import { describeConnection, installed, providerOf } from "./providers";
import { type Connection, readConnection } from "./store";

const heartbeatMs = 15_000;
const stallMs = 5 * 60_000;

export const bounded = async <T>(work: Promise<T>, ms: number) => {
  const timeout = Promise.withResolvers<undefined>();
  const timer = setTimeout(() => timeout.resolve(undefined), ms);
  try {
    return await Promise.race([work, timeout.promise]);
  } finally {
    clearTimeout(timer);
  }
};

export const monitorGateway = (ctx: CommandContext, running: Connection, workerId: string, revision: string) => {
  const controller = new AbortController();
  const { signal } = controller;
  const ended = Promise.withResolvers<void>();
  let reason = "worker_failed";
  let phase = "gateway";
  let lastProgress = Date.now();
  let authorizing = false;
  let deferredSince: number | undefined;
  let nextHeartbeat = 0;
  let checking: Promise<boolean> | undefined;
  const stop = (cause: string) => {
    if (!signal.aborted) {
      reason = cause;
      ended.resolve();
      controller.abort();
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
    if (deferredSince !== undefined && Date.now() - deferredSince >= stallMs) return stop("dispatch_stalled");
    if (Date.now() - lastProgress >= stallMs) return stop("stalled");
    void active("heartbeat").catch(() => stop("heartbeat_failed"));
  }, heartbeatMs);

  return {
    active,
    signal,
    async supervise(work: Promise<void>) {
      await Promise.race([work.then(() => stop("ownership_changed")), ended.promise]);
      // Let dispatch restore an unsent claim before reconciliation sees a terminal run.
      if (authorizing)
        await bounded(
          work.catch(() => undefined),
          5000,
        );
    },
    async authorize(check: () => Promise<DeliveryAuthorization>) {
      if (signal.aborted) return "pending" as const;
      const cancelled = Promise.withResolvers<"pending">();
      const defer = () => cancelled.resolve("pending");
      signal.addEventListener("abort", defer, { once: true });
      authorizing = true;
      try {
        return await Promise.race([check(), cancelled.promise]);
      } finally {
        signal.removeEventListener("abort", defer);
        authorizing = false;
      }
    },
    dispatched(results: (Delivery | undefined)[]) {
      const now = Date.now();
      const advanced = results.some(
        (result) =>
          result &&
          result.status !== "queued" &&
          !(result.status === "failed" && result.retryAt !== null && result.retryAt <= now),
      );
      if (!results.length || advanced) {
        deferredSince = undefined;
        return;
      }
      const deferral = results.includes(undefined) ? "dispatch_failed" : "authorization_pending";
      if (deferredSince === undefined) {
        deferredSince = Date.now();
        ctx.logger.warn("Channel dispatch deferred.", { runId: running.runId, reason: deferral });
      }
      if (Date.now() - deferredSince >= stallMs) stop(deferral);
    },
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
  };
};
