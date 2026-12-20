import { slackMessageId } from "./delivery";
import {
  encodeGatewayFrame,
  type GatewayAddress,
  matchesGateway,
  slackChannelId,
  slackUserId,
} from "./gateway-protocol";
import {
  fileFields,
  type IngressDisposition,
  maxExtraFileNames,
  maxSlackFileRefs,
  readSlackFiles,
  type SlackMessage,
  slackAppId,
  slackFileName,
  validInboundBody,
} from "./slack-ingress";

const ingressAckMs = 2_500;
const dispositions: IngressDisposition[] = ["persisted", "ignored", "retry"];
const correlationId = /^[a-f0-9-]{36}$/;

const asMessage = (value: unknown): SlackMessage | undefined => {
  if (!value || typeof value !== "object") return;
  const message = value as Partial<SlackMessage>;
  const listed = readSlackFiles(message.files);
  const { extraFiles = 0, extraFileNames = [] } = message;
  const shared = listed && { ...listed, extraFileNames, extraFiles };
  if (
    typeof message.appId !== "string" ||
    !slackAppId.test(message.appId) ||
    typeof message.botUserId !== "string" ||
    !slackUserId.test(message.botUserId) ||
    typeof message.teamId !== "string" ||
    typeof message.channelId !== "string" ||
    !slackChannelId.test(message.channelId) ||
    typeof message.senderId !== "string" ||
    !slackUserId.test(message.senderId) ||
    typeof message.eventId !== "string" ||
    !/^Ev[A-Za-z0-9]{2,64}$/.test(message.eventId) ||
    typeof message.messageTs !== "string" ||
    !slackMessageId.test(message.messageTs) ||
    typeof message.threadTs !== "string" ||
    !slackMessageId.test(message.threadTs) ||
    (message.kind !== "message" && message.kind !== "app_mention") ||
    !shared ||
    // Names were sanitized by the gateway. A different list means the frame was not produced by it.
    shared.files.length !== (message.files?.length ?? 0) ||
    !Array.isArray(extraFileNames) ||
    extraFileNames.length > maxExtraFileNames ||
    !extraFileNames.every((name) => typeof name === "string" && slackFileName(name) === name) ||
    !Number.isSafeInteger(extraFiles) ||
    extraFiles < 0 ||
    (extraFiles + extraFileNames.length > 0 && shared.files.length !== maxSlackFileRefs) ||
    (message.tooLong !== undefined && message.tooLong !== true) ||
    !validInboundBody(message.text, shared)
  )
    return;
  const { files: _files, extraFiles: _extra, extraFileNames: _names, ...fields } = message as SlackMessage;
  return { ...fields, ...fileFields(shared) };
};

export const gatewayIngress = (address: GatewayAddress, write: (frame: Uint8Array) => void) => {
  const pending = new Map<string, (disposition: IngressDisposition) => void>();
  return {
    close() {
      for (const finish of pending.values()) finish("retry");
    },
    receive(value: unknown) {
      if (
        !matchesGateway(value, address) ||
        value.kind !== "ingressReceipt" ||
        typeof value.correlationId !== "string"
      ) {
        return false;
      }
      const result = dispositions.find((entry) => entry === value.disposition);
      if (result) pending.get(value.correlationId)?.(result);
      return true;
    },
    async ingest(message: SlackMessage): Promise<IngressDisposition> {
      const id = crypto.randomUUID();
      return new Promise<IngressDisposition>((resolve) => {
        const finish = (result: IngressDisposition) => {
          pending.delete(id);
          clearTimeout(timeout);
          resolve(result);
        };
        const timeout = setTimeout(() => finish("retry"), ingressAckMs);
        pending.set(id, finish);
        try {
          const frame = { version: 1 as const, ...address, kind: "ingress", correlationId: id, message };
          write(encodeGatewayFrame(frame));
        } catch {
          finish("retry");
        }
      });
    },
  };
};

export const readGatewayIngress = (value: unknown, address: GatewayAddress) => {
  if (
    !matchesGateway(value, address) ||
    value.kind !== "ingress" ||
    typeof value.correlationId !== "string" ||
    !correlationId.test(value.correlationId)
  )
    return;
  const message = asMessage(value.message);
  if (!message || address.teamId !== message.teamId) return;
  return { message, correlationId: value.correlationId };
};
