import { setTimeout as sleep } from "node:timers/promises";
import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { slackMessageId } from "./delivery";
import { type GatewayAddress, matchesGateway, slackChannelId } from "./gateway-protocol";
import { type Inbound, inboundId, readInbound } from "./inbound-store";
import { planMayBeVisible, planStepIds } from "./reply-plan";
import { replySegmentId } from "./reply-segments";
import { readDelivery } from "./store";
import { replyId } from "./task-reply";

export const recoverReaction = async (
  storage: ExtensionStorageApi,
  address: GatewayAddress,
  appId: string,
  frame: unknown,
  remove: (event: Inbound) => void,
  signal = new AbortController().signal,
  warn?: () => void,
) => {
  if (!matchesGateway(frame, address) || frame.kind !== "checkReaction") return;
  const { channelId, messageTs, botUserId } = frame;
  if (
    typeof channelId !== "string" ||
    !slackChannelId.test(channelId) ||
    typeof messageTs !== "string" ||
    !slackMessageId.test(messageTs)
  )
    return;
  const id = inboundId({ appId, teamId: address.teamId, channelId, messageTs });
  await retryCleanup(
    async () => {
      const event = await completedReaction(storage, id, botUserId);
      if (event && !signal.aborted) remove(event);
    },
    signal,
    warn,
  );
};

export const retryCleanup = async (run: () => Promise<unknown>, signal: AbortSignal, warn?: () => void) => {
  // Terminal requests have no later worker pass. Keep the restart check
  // independent of ingress and stop retrying when this gateway closes.
  let delay = 1000;
  while (!signal.aborted) {
    try {
      await run();
      return;
    } catch {
      if (delay === 1000) warn?.();
      await sleep(delay, undefined, { signal }).catch(() => undefined);
      delay = Math.min(delay * 2, 300_000);
    }
  }
};

const completedReaction = async (storage: ExtensionStorageApi, id: string, botUserId: unknown) => {
  const { value } = await readInbound(storage, id);
  if (!value || value.botUserId !== botUserId) return;
  if (await workingEnded(storage, value, !!value.supervisor)) return value;
};

// A plan clears native status for every source, but only Supervisor's working eyes.
export async function workingEnded(storage: ExtensionStorageApi, event: Inbound, includePlan: boolean) {
  const terminal = (item: Inbound) => ["completed", "skipped", "failed", "uncertain"].includes(item.status);
  if (terminal(event)) return true;
  if (!event.requestId) return false;
  if (includePlan && !event.joinedAfterPlan) {
    const { value: plan } = await readDelivery(storage, planStepIds(event, event.requestId).plan);
    if (plan && planMayBeVisible(plan)) return true;
  }
  const owner = event.supervisor && event.joinedId ? (await readInbound(storage, event.joinedId)).value : event;
  if (!owner || owner.requestId !== event.requestId) return false;
  if (terminal(owner)) return true;
  if (owner.status !== "replying") return false;
  const first =
    (await readDelivery(storage, replyId(owner))).value ??
    (await readDelivery(storage, replySegmentId(event.conversationId, event.requestId, 0))).value;
  return first?.status === "delivered" || first?.status === "uncertain";
}
