import type { CommandContext } from "@pstdio/sdk/extensions";
import { deliveryAllowed } from "./authorization";
import { type Delivery, type DeliveryTransport, dispatchDelivery, sendingInterrupted } from "./delivery";
import type { monitorGateway } from "./gateway-monitor";
import type { InboundContext } from "./inbound-status";
import { drainInbound } from "./inbound-worker";
import { postAllowed } from "./post";
import { mirrorDelivery, recoverMirrors } from "./post-mirror";
import {
  type Connection,
  channelsChanged,
  connectionDeliveryGeneration,
  deliveryJournal,
  queueVersion,
  readConnection,
  readOutgoingPost,
  reconcileInterruptedDeliveries,
  waitForQueue,
} from "./store";
import { legacyAlertAllowed } from "./supervisor-alerts";

const lookupPending = async (ctx: CommandContext, status: "queued" | "failed", teamId: string) =>
  ctx.storage.records.query({
    index: "deliveries",
    where: {
      all: [
        { field: "teamId", op: "eq", value: teamId },
        { field: "status", op: "eq", value: status },
        { field: "grantRevision", op: "notEmpty" },
        ...(status === "failed"
          ? [
              { field: "retryAt", op: "notEmpty" as const },
              { field: "retryAt", op: "lte" as const, value: Date.now() },
            ]
          : []),
      ],
    },
    orderBy: [{ field: "createdAt", direction: "asc" }],
    fields: ["id"],
    limit: 20,
  });

const busyPause = 500;
const idlePause = 5000;

export const ownsGateway = (current: Connection | undefined, running: Connection) =>
  !!current?.desired &&
  current.health === "verified" &&
  current.teamId === running.teamId &&
  current.generation === running.generation &&
  current.deviceId === running.deviceId &&
  current.workspaceId === running.workspaceId &&
  current.runId === running.runId;

export const outboundWorker = async (
  ctx: InboundContext,
  running: Connection,
  transport: DeliveryTransport,
  signal: AbortSignal,
  providerActive: (idle?: boolean) => Promise<boolean> = async () => true,
  monitor?: ReturnType<typeof monitorGateway>,
) => {
  if (!running.runId) return;
  const journal = deliveryJournal(ctx.storage);
  const localGateway = async (idle = false) =>
    !signal.aborted &&
    ownsGateway((await readConnection(ctx.storage, running.teamId)).value, running) &&
    (await providerActive(idle));

  const authorize = async (delivery: Delivery) => {
    if (
      delivery.target.teamId !== running.teamId ||
      delivery.target.generation !== connectionDeliveryGeneration(running)
    )
      return false;
    if (!(await localGateway())) return "pending" as const;
    if (delivery.id.startsWith("alert-")) {
      const allowed = await legacyAlertAllowed(ctx, delivery);
      return signal.aborted ? ("pending" as const) : allowed;
    }
    const allowed = delivery.id.startsWith("post-")
      ? await postAllowed(ctx, delivery)
      : await deliveryAllowed(ctx.storage, delivery, ctx.projectId, running.deviceId);
    return signal.aborted ? ("pending" as const) : allowed;
  };

  // Poll every half second while there is work. With nothing pending, back off to five seconds so
  // an idle connection does not keep the backend busy; work queued in this process wakes it early.
  let pause = busyPause;
  let mirrorCursor: string | undefined;
  let nextMirror = 0;
  while (await localGateway(true)) {
    monitor?.progress("mirrors");
    const version = queueVersion();
    if (Date.now() >= nextMirror) {
      mirrorCursor = await recoverMirrors(ctx, mirrorCursor).catch(() => undefined);
      nextMirror = Date.now() + idlePause;
    }
    // A delivery this worker left sending, such as one whose result failed to save after Slack
    // accepted it, becomes uncertain without posting again. Other runs' records stay with the supervisor.
    const attemptInProgress = async (workerId: string, delivery: Delivery) =>
      workerId !== running.runId || !sendingInterrupted(delivery, running.runId);
    monitor?.progress("reconcile");
    const reconciled = await reconcileInterruptedDeliveries(ctx.storage, attemptInProgress);
    if (reconciled) await ctx.events.emit(channelsChanged, { section: "deliveries" });
    monitor?.progress("inbound");
    const inboundPending = await drainInbound(ctx, running, transport, localGateway);
    monitor?.progress("deliveries");
    const [queued, retryable] = await Promise.all([
      lookupPending(ctx, "queued", running.teamId),
      lookupPending(ctx, "failed", running.teamId),
    ]);
    const busy = reconciled || inboundPending || queued.records.length > 0 || retryable.records.length > 0;
    pause = busy ? busyPause : Math.min(pause * 2, idlePause);
    const results: (Delivery | undefined)[] = [];
    for (const { fields } of [...queued.records, ...retryable.records]) {
      if (signal.aborted) return;
      if (typeof fields.id !== "string") continue;
      // A failed save leaves the delivery for the next pass of this worker instead of stopping it.
      monitor?.progress("dispatch");
      const result = await dispatchDelivery({
        id: fields.id,
        journal,
        transport: {
          post: ({ target, ...request }) =>
            transport.post({ target: { ...target, generation: running.generation }, ...request }),
        },
        workerId: running.runId,
        authorize: (delivery) => (monitor ? monitor.authorize(() => authorize(delivery)) : authorize(delivery)),
        loadText: (pending) => readOutgoingPost(ctx.storage, pending),
      }).catch(() => undefined);
      results.push(result);
      if (result) {
        await mirrorDelivery(ctx, result).catch(() => undefined);
        await ctx.events.emit(channelsChanged, { section: "deliveries" });
      }
    }
    monitor?.dispatched(results);
    monitor?.progress("wait");
    await waitForQueue(version, pause, signal);
    monitor?.progress("gateway");
  }
};
