import type { CommandContext } from "@pstdio/sdk/extensions";
import type { Delivery, DeliveryJournal } from "./delivery";
import { ownsGateway } from "./outbound";
import { describeConnection, installed, providerOf } from "./providers";
import { type Connection, deliveryJournal, type Health, readConnection } from "./store";
import { rememberUnsent, restoreClaim } from "./unsent-claim";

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
  const deferred = new Map<string, number>();
  const journal = deliveryJournal(ctx.storage);
  let unsent: { previous: Delivery; write: Promise<boolean> } | undefined;
  // Only one dispatch runs at a time. Remember the original record before the claim write,
  // since storage can commit it without returning a response to this worker.
  const tracked: DeliveryJournal = {
    read: journal.read,
    async save(previous, next) {
      if (next.status === "sending") {
        signal.throwIfAborted();
        unsent = { previous, write: journal.save(previous, next) };
        return unsent.write;
      }
      return journal.save(previous, next);
    },
  };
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
    for (const since of deferred.values()) if (Date.now() - since >= stallMs) return stop("dispatch_stalled");
    if (Date.now() - lastProgress >= stallMs) return stop("stalled");
    void active("heartbeat").catch(() => stop("heartbeat_failed"));
  }, heartbeatMs);

  return {
    active,
    signal,
    journal: tracked,
    supervise: (work: Promise<void>) => Promise.race([work.then(() => stop("ownership_changed")), ended.promise]),
    sending() {
      signal.throwIfAborted();
      unsent = undefined;
    },
    async restoreUnsent() {
      if (!unsent || !running.runId) return;
      if (signal.aborted) rememberUnsent(running.runId, unsent.previous);
      await restoreClaim(journal, running.runId, unsent.previous, unsent.write);
    },
    batch(ids: Set<string>) {
      for (const id of deferred.keys()) if (!ids.has(id)) deferred.delete(id);
    },
    async dispatched(id: string, result?: Delivery) {
      if (signal.aborted) return;
      if (!result) await this.restoreUnsent();
      unsent = undefined;
      if (
        result &&
        result.status !== "queued" &&
        !(result.status === "failed" && result.retryAt !== null && result.retryAt <= Date.now())
      ) {
        deferred.delete(id);
        return;
      }
      if (!deferred.has(id)) {
        deferred.set(id, Date.now());
        const reason = result ? "authorization_pending" : "dispatch_failed";
        ctx.logger.warn("Channel dispatch deferred.", { runId: running.runId, reason });
      }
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

export const gatewayHealth = (value: Connection, health: Health, providerWorker?: string, installation?: string) => {
  if (!value.desired || (health === "verified" && value.health !== "starting")) return;
  return {
    health,
    ...(providerWorker ? { providerWorker } : {}),
    ...(installation ? { installation } : {}),
    ...(installation && value.installation && value.installation !== installation
      ? { legacyRevoked: true, deliveryGeneration: value.generation }
      : {}),
    ...(health === "provider_unavailable" ? { legacyRevoked: true } : {}),
  };
};

export const cleanupGateway = async (
  ctx: CommandContext,
  running: Connection,
  report: () => Promise<unknown>,
  restore?: () => Promise<void>,
) => {
  const finish = async (phase: string, operation: () => Promise<unknown>, attempts = 1) => {
    for (let attempt = 0; attempt < attempts; attempt++) {
      const completed = await bounded(
        operation()
          .then(() => true)
          .catch(() => false),
        15_000,
      );
      if (completed) return;
      ctx.logger.warn("Channel gateway cleanup failed.", {
        runId: running.runId,
        phase,
        timedOut: completed === undefined,
      });
    }
  };
  await Promise.all([
    !ctx.signal.aborted && finish("health", report, 2),
    restore && finish("restore", restore, 2),
    finish("stop", () => describeConnection(ctx, running, "stop")),
  ]);
};
