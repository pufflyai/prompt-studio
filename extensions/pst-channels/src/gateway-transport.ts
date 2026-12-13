import {
  type DeliveryTransport,
  type PostResult,
  type SlackStreamAction,
  type SlackTarget,
  slackMessageId,
} from "./delivery";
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
  const send = async (
    target: SlackTarget,
    operation: { kind: "post"; text: string } | { kind: "stream"; action: SlackStreamAction },
  ): Promise<PostResult> => {
    if (closed || pending || target.teamId !== address.teamId || target.generation !== address.generation)
      return { kind: "rejected" };
    const correlationId = crypto.randomUUID();
    const frame = encodeGatewayFrame({
      version: 1 as const,
      ...address,
      ...operation,
      correlationId,
      channelId: target.channelId,
      threadTs: target.threadTs,
    });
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
  };
  return {
    close,
    receive(value) {
      if (!pending || !matchesGateway(value, address) || value.kind !== "receipt" || value.correlationId !== pending.id)
        return;
      pending.finish(resultFromFrame(value.result) ?? uncertain);
    },
    post: ({ target, text }) => send(target, { kind: "post", text }),
    stream: ({ target, action }) => send(target, { kind: "stream", action }),
  };
};

const validText = (text: unknown): text is string =>
  typeof text === "string" && !!text.trim() && text.length <= maxSlackMessageLength;

const readAction = (value: unknown): SlackStreamAction | undefined => {
  if (!value || typeof value !== "object" || !("kind" in value)) return;
  if (
    value.kind === "start" &&
    "recipientId" in value &&
    typeof value.recipientId === "string" &&
    /^[UW][A-Z0-9]{2,40}$/.test(value.recipientId) &&
    "text" in value &&
    validText(value.text)
  )
    return { kind: "start", recipientId: value.recipientId, text: value.text };
  if (!("messageId" in value) || typeof value.messageId !== "string" || !slackMessageId.test(value.messageId)) return;
  if (value.kind === "stop") return { kind: "stop", messageId: value.messageId };
  if (
    value.kind === "append" &&
    "text" in value &&
    typeof value.text === "string" &&
    value.text.length > 0 &&
    value.text.length <= maxSlackMessageLength
  )
    return { kind: "append", messageId: value.messageId, text: value.text };
};

export const serveGatewayPost = async (
  address: GatewayAddress,
  transport: DeliveryTransport,
  value: unknown,
): Promise<PostReceipt> => {
  if (
    !matchesGateway(value, address) ||
    typeof value.correlationId !== "string" ||
    !correlationPattern.test(value.correlationId) ||
    typeof value.channelId !== "string" ||
    !slackChannelId.test(value.channelId) ||
    (value.threadTs !== undefined && (typeof value.threadTs !== "string" || !slackMessageId.test(value.threadTs)))
  ) {
    throw new Error("Invalid gateway request.");
  }
  const target = { ...address, channelId: value.channelId, ...(value.threadTs ? { threadTs: value.threadTs } : {}) };
  let request: Promise<PostResult>;
  if (value.kind === "post" && validText(value.text)) request = transport.post({ target, text: value.text });
  else if (value.kind === "stream" && target.threadTs) {
    const action = readAction(value.action);
    if (!action) throw new Error("Invalid Slack stream action.");
    request = transport.stream?.({ target, action }) ?? Promise.resolve({ kind: "rejected" });
  } else throw new Error("Invalid gateway request.");
  const result = await request.catch(() => uncertain);
  return { version: 1, ...address, kind: "receipt", correlationId: value.correlationId, result };
};

export const serveGatewayRequests = (address: GatewayAddress, transport: DeliveryTransport) => {
  const read = gatewayStream();
  return async function* (data: Uint8Array): AsyncGenerator<PostReceipt> {
    for (const value of read(data)) yield await serveGatewayPost(address, transport, value);
  };
};
