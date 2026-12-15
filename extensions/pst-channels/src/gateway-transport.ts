import {
  type DeliveryAuthorization,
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
  slackUserId,
} from "./gateway-protocol";

type GatewayResult = PostResult | { kind: "audienceConfirmed" };
type GatewayReceipt = GatewayAddress & { version: 1; kind: "receipt"; correlationId: string; result: GatewayResult };
const correlationPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const receiptTimeoutMs = 12_000;
const uncertain = { kind: "uncertain" } as const;

const resultFromFrame = (value: unknown): GatewayResult | undefined => {
  if (!value || typeof value !== "object" || !("kind" in value)) return;
  switch (value.kind) {
    case "audienceConfirmed":
      return { kind: "audienceConfirmed" };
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
    case "authorizationPending":
      return { kind: "authorizationPending" };
    case "accessDenied":
      return { kind: "accessDenied" };
    case "uncertain":
      return uncertain;
  }
};

export const gatewayRequests = (
  address: GatewayAddress,
  write: (frame: Uint8Array) => Promise<void>,
  onTransportLost: () => void = () => {},
): DeliveryTransport & { receive(value: unknown): void; close(): void } => {
  let pending:
    | {
        id: string;
        authorize?: () => Promise<DeliveryAuthorization>;
        mayHaveWritten: boolean;
        finish: (result: GatewayResult) => void;
      }
    | undefined;
  let closed = false;
  const close = () => {
    closed = true;
    pending?.finish(pending.mayHaveWritten ? uncertain : { kind: "authorizationPending" });
  };
  const send = async (
    target: SlackTarget,
    operation: { kind: "post"; text: string } | { kind: "stream"; action: SlackStreamAction } | { kind: "audience" },
    authorize?: () => Promise<DeliveryAuthorization>,
  ): Promise<GatewayResult> => {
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
      botUserId: target.botUserId,
    });
    return new Promise<GatewayResult>((resolve) => {
      const fail = () => {
        close();
        onTransportLost();
      };
      const timeout = setTimeout(fail, receiptTimeoutMs);
      pending = {
        id: correlationId,
        authorize,
        mayHaveWritten: operation.kind === "post" && !target.threadTs,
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
      const request = pending;
      if (!request || !matchesGateway(value, address) || value.correlationId !== request.id) return;
      if (value.kind === "receipt") request.finish(resultFromFrame(value.result) ?? uncertain);
      if (value.kind === "checkWrite") {
        const authorize = request.authorize;
        // Consume the callback so a duplicate challenge cannot approve the same write again.
        request.authorize = undefined;
        void Promise.resolve()
          .then(() => authorize?.() ?? false)
          .catch(() => "pending" as const)
          .then((permission) => {
            if (request !== pending) return;
            if (permission === true) request.mayHaveWritten = true;
            return write(
              encodeGatewayFrame({
                version: 1 as const,
                ...address,
                kind: "writePermission",
                correlationId: request.id,
                permission,
              }),
            );
          })
          .catch(() => {
            close();
            onTransportLost();
          });
      }
    },
    async audience(target) {
      const { kind } = await send(target, { kind: "audience" });
      if (kind === "audienceConfirmed") return true;
      return kind === "rejected" ? false : "pending";
    },
    async post({ target, text, authorize }) {
      const result = await send(target, { kind: "post", text }, authorize);
      return result.kind === "audienceConfirmed" ? uncertain : result;
    },
    async stream({ target, action, authorize }) {
      const result = await send(target, { kind: "stream", action }, authorize);
      return result.kind === "audienceConfirmed" ? uncertain : result;
    },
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

// The gateway has already checked Slack's audience when it asks the worker to
// recheck the project records. No Slack write has started while this is pending.
export const gatewayWritePermissions = (address: GatewayAddress, write: (frame: Uint8Array) => void) => {
  let closed = false;
  let pending: { id: string; resolve(permission: DeliveryAuthorization): void } | undefined;
  return {
    check: (correlationId: string) =>
      new Promise<DeliveryAuthorization>((resolve) => {
        if (closed) return resolve("pending");
        pending = { id: correlationId, resolve };
        write(encodeGatewayFrame({ version: 1 as const, ...address, kind: "checkWrite", correlationId }));
      }),
    receive(value: unknown) {
      if (!matchesGateway(value, address) || value.kind !== "writePermission") return false;
      if (pending && value.correlationId === pending.id) {
        const { permission } = value;
        pending.resolve(permission === true || permission === "pending" ? permission : false);
        pending = undefined;
      }
      return true;
    },
    close() {
      closed = true;
      pending?.resolve("pending");
      pending = undefined;
    },
  };
};

export const serveGatewayPost = async (
  address: GatewayAddress,
  transport: DeliveryTransport,
  value: unknown,
  checkWrite?: (correlationId: string) => Promise<DeliveryAuthorization>,
): Promise<GatewayReceipt> => {
  if (
    !matchesGateway(value, address) ||
    typeof value.correlationId !== "string" ||
    !correlationPattern.test(value.correlationId) ||
    typeof value.channelId !== "string" ||
    !slackChannelId.test(value.channelId) ||
    (value.botUserId !== undefined && (typeof value.botUserId !== "string" || !slackUserId.test(value.botUserId))) ||
    (value.threadTs !== undefined && (typeof value.threadTs !== "string" || !slackMessageId.test(value.threadTs)))
  ) {
    throw new Error("Invalid gateway request.");
  }
  const target = {
    ...address,
    channelId: value.channelId,
    ...(value.threadTs ? { threadTs: value.threadTs } : {}),
    ...(value.botUserId ? { botUserId: value.botUserId } : {}),
  };
  const correlationId = value.correlationId;
  const authorization = target.threadTs && checkWrite ? { authorize: () => checkWrite(correlationId) } : {};
  let request: Promise<GatewayResult>;
  if (value.kind === "post" && validText(value.text))
    request = transport.post({ target, text: value.text, ...authorization });
  else if (value.kind === "audience" && target.threadTs) {
    request = Promise.resolve(transport.audience?.(target)).then((allowed) => {
      if (allowed === true) return { kind: "audienceConfirmed" };
      return allowed === false ? { kind: "rejected" } : uncertain;
    });
  } else if (value.kind === "stream" && target.threadTs) {
    const action = readAction(value.action);
    if (!action) throw new Error("Invalid Slack stream action.");
    request = transport.stream?.({ target, action, ...authorization }) ?? Promise.resolve({ kind: "rejected" });
  } else throw new Error("Invalid gateway request.");
  const result = await request.catch(() => uncertain);
  return { version: 1, ...address, kind: "receipt", correlationId: value.correlationId, result };
};

export const serveGatewayRequests = (address: GatewayAddress, transport: DeliveryTransport) => {
  const read = gatewayStream();
  return async function* (data: Uint8Array): AsyncGenerator<GatewayReceipt> {
    for (const value of read(data)) yield await serveGatewayPost(address, transport, value);
  };
};
