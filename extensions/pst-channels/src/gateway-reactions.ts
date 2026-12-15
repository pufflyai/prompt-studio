import type { ExtensionStorageApi } from "@pstdio/sdk/extensions";
import { slackMessageId } from "./delivery";
import { encodeGatewayFrame, type GatewayAddress, matchesGateway, slackChannelId } from "./gateway-protocol";
import { allowsInbound, type Inbound, inboundId, readBinding, readInbound } from "./inbound-store";
import { replySegmentId } from "./reply-segments";
import { readDelivery } from "./store";

type Target = Pick<Inbound, "id" | "teamId" | "botUserId" | "channelId" | "messageTs">;
export type Reaction = (
  action: "add" | "remove",
  channel: string,
  timestamp: string,
  signal?: AbortSignal,
  authorize?: () => Promise<boolean>,
  warn?: () => void,
) => Promise<void>;

export const gatewayReactions = (address: GatewayAddress, write: (frame: Uint8Array) => Promise<unknown>) => {
  const send = async (action: "add" | "remove", { id, teamId, botUserId, channelId, messageTs }: Target) => {
    if (teamId !== address.teamId || !botUserId) return;
    await write(
      encodeGatewayFrame({ version: 1, ...address, kind: "eyes", id, action, botUserId, channelId, messageTs }),
    );
  };
  const pending = new Set<string>();
  const request = (action: "add" | "remove", message: Target) => {
    void send(action, message).catch(() => console.warn("Could not request Slack reaction."));
  };
  // Only a new inbox commit arms an acknowledgement. The admission guard
  // can finish it first if the independent binding read is slow.
  const add = (event: Inbound) => {
    if (pending.delete(event.id)) request("add", event);
  };
  return {
    accept(storage: ExtensionStorageApi, event: Inbound, active: () => Promise<boolean>) {
      pending.add(event.id);
      void Promise.all([readBinding(storage, event.channelId), active()])
        .then(([{ value }, current]) => {
          if (current && value?.generation === event.generation && allowsInbound(value, event)) add(event);
        })
        .catch(() => console.warn("Could not verify Slack acknowledgement."))
        .finally(() => pending.delete(event.id));
    },
    add,
    remove(event: Inbound) {
      pending.delete(event.id);
      request("remove", event);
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
  check?: (id: string) => Promise<boolean>,
) => {
  // A fast reply can finish while Slack is still adding eyes. Serialize only
  // reactions for the same message, never ingress or reply delivery.
  const pending = new Map<string, { task: Promise<void>; controller: AbortController }>();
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
    const authorize = check
      ? () => (typeof frame.id === "string" ? check(frame.id) : Promise.resolve(false))
      : undefined;
    const key = `${channelId}:${messageTs}`;
    const previous = pending.get(key);
    if (action === "remove") previous?.controller.abort();
    const controller = new AbortController();
    let warned = false;
    const warn = () => {
      if (warned) return;
      warned = true;
      write(encodeGatewayFrame({ version: 1, ...address, kind: "reactionFailed", action }));
    };
    const task = (previous?.task ?? Promise.resolve())
      .then(() => react(action, channelId, messageTs, controller.signal, authorize, warn))
      .catch(warn)
      .finally(() => {
        if (pending.get(key)?.task === task) pending.delete(key);
      });
    pending.set(key, { task, controller });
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
