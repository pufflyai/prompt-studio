import type { CommandContext } from "@pstdio/sdk/extensions";
import { channelError } from "./authorization";
import { deliveryJournal, queueVersion, waitForQueue } from "./store";

// The worker owns retries and may run in another process. A timeout does not cancel its write.
export async function postReceipt(ctx: CommandContext, id: string, timeoutMs = 30_000) {
  const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(timeoutMs)]);
  const pending = () =>
    channelError(
      "delivery_pending",
      `Slack delivery ${id} is still pending and may post later. Check deliveries before retrying with the same key.`,
    );
  const journal = deliveryJournal(ctx.storage);
  const deadline = performance.now() + timeoutMs;
  const stopped = Promise.withResolvers<never>();
  const stop = () => stopped.reject(pending());
  if (signal.aborted) throw pending();
  signal.addEventListener("abort", stop, { once: true });
  try {
    while (!signal.aborted) {
      const version = queueVersion();
      const delivery = await Promise.race([journal.read(id), stopped.promise]);
      if (!delivery || delivery.status === "uncertain" || (delivery.status === "delivered" && !delivery.receipt))
        throw channelError("delivery_uncertain", `Slack delivery ${id} is uncertain. Check Slack before retrying.`);
      if (delivery.status === "delivered" && delivery.receipt)
        return { receipt: delivery.receipt, uploadTs: delivery.uploadTs };
      if (delivery.status === "abandoned" || (delivery.status === "failed" && delivery.retryAt === null)) {
        const reason = delivery.error ?? delivery.status;
        throw channelError(reason, `Slack delivery ${id} failed (${reason}).`);
      }
      if (delivery.retryAt && delivery.retryAt - Date.now() > deadline - performance.now()) throw pending();
      await waitForQueue(version, 250, signal);
    }
    throw pending();
  } finally {
    signal.removeEventListener("abort", stop);
  }
}
