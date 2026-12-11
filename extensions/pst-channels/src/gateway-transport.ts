import { type DeliveryTransport, type PostResult, slackMessageId } from "./delivery";
import {
  encodeGatewayFrame,
  type GatewayAddress,
  gatewayStream,
  matchesGateway,
  maxSlackMessageLength,
  slackChannelId,
} from "./gateway-protocol";

type PostReceipt = GatewayAddress & { version: 1; kind: "receipt"; correlationId: string; result: PostResult };
const correlationPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const receiptTimeoutMs = 12_000;
const uncertain = { kind: "uncertain" } as const;

const resultFromFrame = (value: unknown): PostResult | undefined => {
  if (!value || typeof value !== "object" || !("kind" in value)) return;
  switch (value.kind) {
    case "delivered":
      if ("messageId" in value && typeof value.messageId === "string" && slackMessageId.test(value.messageId)) {
        return { kind: "delivered", messageId: value.messageId };
      }
      break;
    case "rateLimited":
      if (
        "retryAfterMs" in value &&
        typeof value.retryAfterMs === "number" &&
        Number.isFinite(value.retryAfterMs) &&
        value.retryAfterMs >= 0
      ) {
        return { kind: "rateLimited", retryAfterMs: value.retryAfterMs };
      }
      break;
    case "rejected":
      return { kind: "rejected" };
    case "uncertain":
      return uncertain;
  }
};

export const gatewayRequests = (
  address: GatewayAddress,
  write: (frame: Uint8Array) => Promise<void>,
  onTransportLost: () => void = () => {},
): DeliveryTransport & { receive(value: unknown): void; close(): void } => {
  let pending: { id: string; finish: (result: PostResult) => void } | undefined;
  let closed = false;
  const close = () => {
    closed = true;
    pending?.finish(uncertain);
  };
  return {
    close,
    receive(value) {
      if (!pending || !matchesGateway(value, address) || value.kind !== "receipt" || value.correlationId !== pending.id)
        return;
      pending.finish(resultFromFrame(value.result) ?? uncertain);
    },
    async post({ target, text }) {
      if (closed || pending || target.teamId !== address.teamId || target.generation !== address.generation) {
        return { kind: "rejected" };
      }
      const correlationId = crypto.randomUUID();
      const request = {
        version: 1 as const,
        ...address,
        kind: "post",
        correlationId,
        channelId: target.channelId,
        threadTs: target.threadTs,
        text,
      };
      const frame = encodeGatewayFrame(request);
      return new Promise<PostResult>((resolve) => {
        const fail = () => {
          close();
          onTransportLost();
        };
        const timeout = setTimeout(fail, receiptTimeoutMs);
        pending = {
          id: correlationId,
          finish: (result) => {
            pending = undefined;
            clearTimeout(timeout);
            resolve(result);
          },
        };
        void write(frame).catch(fail);
      });
    },
  };
};

export const serveGatewayPost = async (
  address: GatewayAddress,
  transport: DeliveryTransport,
  value: unknown,
): Promise<PostReceipt> => {
  if (
    !matchesGateway(value, address) ||
    value.kind !== "post" ||
    typeof value.correlationId !== "string" ||
    !correlationPattern.test(value.correlationId) ||
    typeof value.channelId !== "string" ||
    !slackChannelId.test(value.channelId) ||
    (value.threadTs !== undefined && (typeof value.threadTs !== "string" || !slackMessageId.test(value.threadTs))) ||
    typeof value.text !== "string" ||
    !value.text.trim() ||
    value.text.length > maxSlackMessageLength
  ) {
    throw new Error("Invalid gateway request.");
  }
  const target = { ...address, channelId: value.channelId, ...(value.threadTs ? { threadTs: value.threadTs } : {}) };
  const result = await transport.post({ target, text: value.text }).catch(() => uncertain);
  return { version: 1, ...address, kind: "receipt", correlationId: value.correlationId, result };
};

export const serveGatewayRequests = (address: GatewayAddress, transport: DeliveryTransport) => {
  const read = gatewayStream();
  return async function* (data: Uint8Array): AsyncGenerator<PostReceipt> {
    for (const value of read(data)) yield await serveGatewayPost(address, transport, value);
  };
};
