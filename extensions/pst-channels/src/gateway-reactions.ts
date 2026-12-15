import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { slackMessageId } from "./delivery";
import { encodeGatewayFrame, type GatewayAddress, matchesGateway, slackChannelId } from "./gateway-protocol";
import { type Inbound, inboundId, readInbound } from "./inbound-store";
import { replySegmentId } from "./reply-segments";
import { readDelivery } from "./store";

type Target = Pick<Inbound, "id" | "teamId" | "botUserId" | "channelId" | "messageTs">;
export type Reaction = (
  action: "add" | "remove",
  channel: string,
  timestamp: string,
  warn?: () => void,
) => Promise<void>;

export const gatewayReactions = (address: GatewayAddress, write: (frame: Uint8Array) => Promise<unknown>) => {
  // Only new submissions reach add. The durable inbox retains queued messages
  // over restarts. Suppress repeated admission attempts until terminal cleanup.
  const attempted = new Set<string>();
  const send = async (action: "add" | "remove", { teamId, botUserId, channelId, messageTs }: Target) => {
    if (teamId !== address.teamId || !botUserId) return;
    await write(encodeGatewayFrame({ version: 1, ...address, kind: "eyes", action, botUserId, channelId, messageTs }));
  };
  return {
    add(event: Inbound) {
      // A file outcome or retry also proves preparation already began on a prior gateway.
      if (event.fileRetry || event.attachments?.length || attempted.has(event.id)) return;
      attempted.add(event.id);
      void send("add", event).catch(() => console.warn("Could not request Slack acknowledgement."));
    },
    remove(event: Inbound) {
      attempted.delete(event.id);
      void send("remove", event).catch(() => console.warn("Could not request Slack reaction cleanup."));
    },
  };
};

export const reactionWarning = (address: GatewayAddress, frame: unknown) => {
  if (!matchesGateway(frame, address) || frame.kind !== "reactionFailed") return;
  if (frame.action === "add" || frame.action === "remove") return `Slack reactions.${frame.action} failed.`;
};

export const receiveReactions = (
  address: GatewayAddress,
  botUserId: string,
  react: Reaction,
  write: (frame: Uint8Array) => void,
) => {
  // A fast reply can finish while Slack is still adding eyes. Serialize only
  // reactions for the same message, never ingress or reply delivery.
  const pending = new Map<string, Promise<void>>();
  return (frame: unknown) => {
    if (!matchesGateway(frame, address) || frame.kind !== "eyes") return false;
    const { action, channelId, messageTs } = frame;
    if (
      frame.botUserId !== botUserId ||
      (action !== "add" && action !== "remove") ||
      typeof channelId !== "string" ||
      !slackChannelId.test(channelId) ||
      typeof messageTs !== "string" ||
      !slackMessageId.test(messageTs)
    )
      return true;
    const key = `${channelId}:${messageTs}`;
    const previous = pending.get(key);
    let warned = false;
    const warn = () => {
      if (warned) return;
      warned = true;
      write(encodeGatewayFrame({ version: 1, ...address, kind: "reactionFailed", action }));
    };
    const run = async () => react(action, channelId, messageTs, warn);
    const task = (previous ? previous.then(run) : run()).catch(warn).finally(() => {
      if (pending.get(key) === task) pending.delete(key);
    });
    pending.set(key, task);
    return true;
  };
};

export const recoverReaction = async (
  storage: ExtensionStorageApi,
  address: GatewayAddress,
  appId: string,
  frame: unknown,
  remove: (event: Inbound) => void,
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
  const { value } = await readInbound(storage, inboundId({ appId, teamId: address.teamId, channelId, messageTs }));
  if (!value || value.botUserId !== botUserId) return;
  if (["completed", "skipped", "failed", "uncertain"].includes(value.status)) return remove(value);
  if (value.status === "replying" && value.requestId) {
    const first = await readDelivery(storage, replySegmentId(value.conversationId, value.requestId, 0));
    if (first.value?.status === "delivered") remove(value);
  }
};
