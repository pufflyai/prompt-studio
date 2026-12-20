import { setTimeout as sleep } from "node:timers/promises";
import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { slackMessageId } from "./delivery";
import { type GatewayAddress, matchesGateway, slackChannelId } from "./gateway-protocol";
import { type Inbound, inboundId, readInbound } from "./inbound-store";
import { planStepIds } from "./plan-opening";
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
  if (["completed", "skipped", "failed", "uncertain"].includes(value.status)) return value;
  if (value.supervisor && value.requestId) {
    const plan = await readDelivery(storage, planStepIds(value, value.requestId).plan);
    if (plan.value?.status === "delivered" || plan.value?.status === "uncertain") return value;
  }
  if (value.status === "replying" && value.requestId) {
    if ((await readDelivery(storage, replyId(value))).value?.status === "delivered") return value;
    const first = await readDelivery(storage, replySegmentId(value.conversationId, value.requestId, 0));
    if (first.value?.status === "delivered") return value;
  }
};
