import { setTimeout as sleep } from "node:timers/promises";

import {
  type DeliveryAuthorization,
  type DeliveryTransport,
  emojiName,
  type PostResult,
  type SlackTarget,
  slackMessageId,
} from "./delivery";
import { encodeGatewayFrame, type GatewayAddress, matchesGateway, slackChannelId } from "./gateway-protocol";
import type { Inbound } from "./status-event";

type Target = Pick<Inbound, "id" | "teamId" | "botUserId" | "channelId" | "messageTs">;
export type Reaction = (
  action: "add" | "remove",
  channel: string,
  timestamp: string,
  warn?: () => void,
) => Promise<void>;

export const gatewayReactions = (
  address: GatewayAddress,
  write: (frame: Uint8Array) => Promise<unknown>,
  signal = new AbortController().signal,
) => {
  // A native status may fail for the first time after file preparation.
  // Deduplicate by actual attempts here and durable reaction markers in the gateway.
  const attempted = new Set<string>();
  const send = async (action: "add" | "remove", { teamId, botUserId, channelId, messageTs }: Target) => {
    if (teamId !== address.teamId || !botUserId) return;
    await write(encodeGatewayFrame({ version: 1, ...address, kind: "eyes", action, botUserId, channelId, messageTs }));
  };
  return {
    add(event: Inbound) {
      if (attempted.has(event.id)) return;
      attempted.add(event.id);
      void send("add", event).catch(() => console.warn("Could not request Slack acknowledgement."));
    },
    remove(event: Inbound) {
      attempted.delete(event.id);
      void retryCleanup(
        () => send("remove", event),
        signal,
        () => console.warn("Could not request Slack reaction cleanup."),
      );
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

// Registration can lag the gateway. A terminal message has no later worker pass.
export const recoverWorkingReaction = (
  read: () => Promise<{ remove?: Inbound } | undefined>,
  remove: (event: Inbound) => void,
  signal: AbortSignal,
  warn: () => void,
) =>
  retryCleanup(
    async () => {
      const result = await read();
      if (!result) throw new Error("Reaction recovery unavailable.");
      if (result.remove && !signal.aborted) remove(result.remove);
    },
    signal,
    warn,
  );

export const serveReaction = (
  transport: DeliveryTransport,
  target: SlackTarget,
  value: Record<string, unknown>,
  authorize?: () => Promise<DeliveryAuthorization>,
): Promise<PostResult> => {
  const { action, emoji, messageTs } = value;
  if (
    !target.threadTs ||
    !authorize ||
    (action !== "add" && action !== "remove") ||
    typeof emoji !== "string" ||
    !emojiName.test(emoji) ||
    typeof messageTs !== "string" ||
    !slackMessageId.test(messageTs)
  )
    throw new Error("Invalid Slack reaction.");
  return (
    transport.reaction?.({ target, action, emoji, messageTs, authorize, protect: value.protect === true }) ??
    Promise.resolve({ kind: "rejected" })
  );
};
