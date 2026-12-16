import { setTimeout as sleep } from "node:timers/promises";
import type { CommandContext } from "@pstdio/sdk/extensions";
import { deliveryGrantAllows } from "./authorization";
import { type Delivery, type DeliveryTransport, dispatchDelivery, sendingInterrupted } from "./delivery";
import type { InboundContext } from "./inbound-status";
import { drainInbound } from "./inbound-worker";
import {
  type Connection,
  channelsChanged,
  connectionDeliveryGeneration,
  deliveryJournal,
  readConnection,
  readDeliveryText,
  reconcileInterruptedDeliveries,
} from "./store";
import { alertAllowed } from "./supervisor-alerts";

const lookupPending = async (ctx: CommandContext, status: "queued" | "failed") =>
  ctx.storage.records.query({
    index: "deliveries",
    where: {
      all: [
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
) => {
  if (!running.runId) return;
  const journal = deliveryJournal(ctx.storage);
  const localGateway = async () =>
    !signal.aborted &&
    (await ctx.account.projectSyncStatus()).state === "local" &&
    ownsGateway((await readConnection(ctx.storage)).value, running);

  const authorize = async (delivery: Delivery) => {
    if (
      signal.aborted ||
      delivery.target.teamId !== running.teamId ||
      delivery.target.generation !== connectionDeliveryGeneration(running) ||
      !(await localGateway())
    )
      return false;
    const allowed = delivery.id.startsWith("alert-")
      ? await alertAllowed(ctx, delivery)
      : await deliveryGrantAllows(ctx.storage, delivery, ctx.projectId);
    return !signal.aborted && allowed;
  };

  while (await localGateway()) {
    // A delivery this worker left sending, such as one whose result failed to save after Slack
    // accepted it, becomes uncertain without posting again. Other runs' records stay with the supervisor.
    const attemptInProgress = async (workerId: string, delivery: Delivery) =>
      workerId !== running.runId || !sendingInterrupted(delivery, running.runId);
    if (await reconcileInterruptedDeliveries(ctx.storage, attemptInProgress)) {
      await ctx.events.emit(channelsChanged, { section: "deliveries" });
    }
    await drainInbound(ctx, running, transport, localGateway);
    const [queued, retryable] = await Promise.all([lookupPending(ctx, "queued"), lookupPending(ctx, "failed")]);
    for (const { fields } of [...queued.records, ...retryable.records]) {
      if (signal.aborted) return;
      if (typeof fields.id !== "string") continue;
      // A failed save leaves the delivery for the next pass of this worker instead of stopping it.
      const result = await dispatchDelivery({
        id: fields.id,
        journal,
        transport: {
          post: ({ target, text }) => transport.post({ target: { ...target, generation: running.generation }, text }),
        },
        workerId: running.runId,
        authorize,
        loadText: (pending) => readDeliveryText(ctx.storage, pending),
      }).catch(() => undefined);
      if (result) await ctx.events.emit(channelsChanged, { section: "deliveries" });
    }
    await sleep(500, undefined, { signal }).catch((error: unknown) => {
      if (!signal.aborted) throw error;
    });
  }
};
