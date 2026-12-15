import {
  type DeliveryAuthorization,
  type DeliveryTransport,
  maxSlackFileBytes,
  type PostResult,
  type SlackFileResult,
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
import { slackFileId, slackFileName } from "./slack-ingress";

type FileMetadata = Extract<SlackFileResult, { kind: "file" }>;
type GatewayResult = PostResult | { kind: "audienceConfirmed" } | FileMetadata | { kind: "unavailable" };
type GatewayReceipt = GatewayAddress & { version: 1; kind: "receipt"; correlationId: string; result: GatewayResult };
type GatewayFileChunk = GatewayAddress & { version: 1; kind: "fileChunk"; correlationId: string; data: string };
type GatewayOperation =
  | { kind: "post"; text: string }
  | { kind: "stream"; action: SlackStreamAction }
  | { kind: "audience"; messageTs?: string }
  | { kind: "file"; fileId: string; maxBytes?: number };
const correlationPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const receiptTimeoutMs = 12_000;
// The gateway gives up on a Slack download after 90 seconds. Wait a little longer for its answer.
const fileDownloadTimeoutMs = 100_000;
// Base64 keeps each chunk frame within the 64 KB gateway frame limit.
const fileChunkBytes = 45_000;
const uncertain = { kind: "uncertain" } as const;
const unavailable = { kind: "unavailable" } as const;

const validSize = (value: unknown, limit = Number.MAX_SAFE_INTEGER): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= limit;

const fileFromFrame = (value: object): FileMetadata | undefined => {
  if (!("name" in value) || !("mimeType" in value) || !("size" in value)) return;
  const { name, mimeType, size } = value;
  if (typeof name !== "string" || slackFileName(name) !== name || !validSize(size)) return;
  if (mimeType !== null && (typeof mimeType !== "string" || !/^[\w.+-]+\/[\w.+-]+$/.test(mimeType))) return;
  return { kind: "file", name, mimeType, size };
};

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
    case "unavailable":
      return unavailable;
    case "file":
      return fileFromFrame(value);
  }
};

const postResult = (result: GatewayResult): PostResult =>
  result.kind === "audienceConfirmed" || result.kind === "file" || result.kind === "unavailable" ? uncertain : result;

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
        file?: { maxBytes: number; chunks: Uint8Array[]; received: number };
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
    operation: GatewayOperation,
    authorize?: () => Promise<DeliveryAuthorization>,
  ): Promise<GatewayResult & { data?: Uint8Array }> => {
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
    return new Promise<GatewayResult & { data?: Uint8Array }>((resolve) => {
      const fail = () => {
        close();
        onTransportLost();
      };
      const download = operation.kind === "file" && operation.maxBytes !== undefined;
      const timeout = setTimeout(fail, download ? fileDownloadTimeoutMs : receiptTimeoutMs);
      const file =
        operation.kind === "file" ? { maxBytes: operation.maxBytes ?? 0, chunks: [], received: 0 } : undefined;
      pending = {
        id: correlationId,
        authorize,
        mayHaveWritten: operation.kind === "post" && !target.threadTs,
        file,
        finish: (result) => {
          pending = undefined;
          clearTimeout(timeout);
          if (result.kind !== "file" || !file) return resolve(result);
          // A download must deliver exactly the bytes Slack reported, within the requested limit. Metadata reads carry none.
          const expected = download ? result.size : 0;
          if (file.received !== expected || file.received > file.maxBytes) return resolve(unavailable);
          resolve(download ? { ...result, data: Buffer.concat(file.chunks, file.received) } : result);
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
      if (value.kind === "fileChunk" && request.file && typeof value.data === "string") {
        const chunk = Buffer.from(value.data, "base64");
        request.file.received += chunk.length;
        // Keep counting past the limit so the receipt fails without retaining the excess.
        if (request.file.received <= request.file.maxBytes) request.file.chunks.push(chunk);
        else request.file.chunks = [];
      }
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
    async audience(target, ack) {
      const { kind } = await send(target, { kind: "audience", messageTs: ack?.messageTs }, ack?.authorize);
      if (kind === "audienceConfirmed") return true;
      return kind === "rejected" ? false : "pending";
    },
    async post({ target, text, authorize }) {
      return postResult(await send(target, { kind: "post", text }, authorize));
    },
    async stream({ target, action, authorize }) {
      return postResult(await send(target, { kind: "stream", action }, authorize));
    },
    async slackFile({ target, fileId, maxBytes }): Promise<SlackFileResult> {
      // A busy or closed transport has not asked Slack yet. The worker retries on its next pass.
      if (closed || pending) return { kind: "retry" };
      if (!slackFileId.test(fileId) || (maxBytes !== undefined && !validSize(maxBytes, maxSlackFileBytes)))
        return unavailable;
      const result = await send(target, { kind: "file", fileId, ...(maxBytes === undefined ? {} : { maxBytes }) });
      switch (result.kind) {
        case "file":
        case "unavailable":
        case "rateLimited":
          return result;
        case "authorizationPending":
          return { kind: "retry" };
        default:
          return unavailable;
      }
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

const fileRequest = (value: Record<string, unknown>) => {
  const { kind, fileId, maxBytes } = value;
  if (kind !== "file" || typeof fileId !== "string" || !slackFileId.test(fileId))
    throw new Error("Invalid gateway request.");
  if (maxBytes !== undefined && !validSize(maxBytes, maxSlackFileBytes)) throw new Error("Invalid Slack file request.");
  return { fileId, ...(maxBytes === undefined ? {} : { maxBytes }) };
};

// Sends a downloaded file as base64 chunks before its metadata receipt.
const serveFile = async (
  transport: DeliveryTransport,
  target: SlackTarget,
  file: ReturnType<typeof fileRequest>,
  emit: (chunk: string) => void,
): Promise<GatewayResult> => {
  const result = (await transport.slackFile?.({ target, ...file })) ?? unavailable;
  if (result.kind === "retry") return unavailable;
  if (result.kind !== "file") return result;
  const { data, ...metadata } = result;
  if (file.maxBytes === undefined) return metadata;
  if (!data || data.length !== metadata.size || data.length > file.maxBytes) return unavailable;
  for (let offset = 0; offset < data.length; offset += fileChunkBytes)
    emit(Buffer.from(data.subarray(offset, offset + fileChunkBytes)).toString("base64"));
  return metadata;
};

export const serveGatewayPost = async (
  address: GatewayAddress,
  transport: DeliveryTransport,
  value: unknown,
  checkWrite?: (correlationId: string) => Promise<DeliveryAuthorization>,
  emit: (chunk: GatewayFileChunk) => void = () => {},
  acknowledge?: (frame: unknown) => void,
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
    request = Promise.resolve(transport.audience?.(target)).then(async (allowed): Promise<GatewayResult> => {
      if (allowed !== true) return allowed === false ? { kind: "rejected" } : uncertain;
      const { messageTs } = value;
      // Use this admission's live Slack audience. Recheck the binding after
      // the lookup, dispatch before the receipt, never await Slack's write.
      if (
        acknowledge &&
        typeof messageTs === "string" &&
        slackMessageId.test(messageTs) &&
        (await authorization.authorize?.()) === true
      ) {
        acknowledge({ version: 1, ...target, kind: "eyes", action: "add", messageTs });
      }
      return { kind: "audienceConfirmed" };
    });
  } else if (value.kind === "stream" && target.threadTs) {
    const action = readAction(value.action);
    if (!action) throw new Error("Invalid Slack stream action.");
    request = transport.stream?.({ target, action, ...authorization }) ?? Promise.resolve({ kind: "rejected" });
  } else {
    request = serveFile(transport, target, fileRequest(value), (data) =>
      emit({ version: 1, ...address, kind: "fileChunk", correlationId, data }),
    ).catch(() => unavailable);
  }
  const result = await request.catch(() => uncertain);
  return { version: 1, ...address, kind: "receipt", correlationId: value.correlationId, result };
};

export const serveGatewayRequests = (address: GatewayAddress, transport: DeliveryTransport) => {
  const read = gatewayStream();
  return async function* (data: Uint8Array): AsyncGenerator<GatewayReceipt | GatewayFileChunk> {
    for (const value of read(data)) {
      const chunks: GatewayFileChunk[] = [];
      const receipt = await serveGatewayPost(address, transport, value, undefined, (chunk) => chunks.push(chunk));
      yield* chunks;
      yield receipt;
    }
  };
};
