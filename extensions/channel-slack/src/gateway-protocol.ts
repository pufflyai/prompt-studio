import { type SlackStreamAction, slackMessageId } from "./delivery";

export const slackTokenVariable = "CHANNELS_SLACK_BOT_TOKEN";
export const slackTeamId = /^T[A-Z0-9]{2,40}$/;
export const slackUserId = /^[UW][A-Z0-9]{2,40}$/;
export const slackChannelId = /^[CDG][A-Z0-9]{2,40}$/;
export const maxSlackMessageLength = 3000;

const gatewayHealth = ["verified", "credential_unavailable", "wrong_workspace", "offline"] as const;
type GatewayHealth = (typeof gatewayHealth)[number];
export type GatewayAddress = { teamId: string; generation: number };
export type GatewayFrame = GatewayAddress & { version: 1; health: GatewayHealth };
const maxFrameSize = 64 * 1024;

export const encodeGatewayFrame = <T extends GatewayAddress & { version: 1 }>(data: T) => {
  const json = Buffer.from(JSON.stringify(data));
  if (json.length > maxFrameSize) throw new Error("Gateway frame exceeds the protocol limit.");
  const output = Buffer.alloc(4 + json.length);
  output.writeUInt32BE(json.length);
  json.copy(output, 4);
  return output;
};

export const gatewayStream = () => {
  const header = Buffer.alloc(4);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let body: Buffer | undefined;
  let filled = 0;
  return function* (data: Uint8Array): Generator<unknown> {
    let offset = 0;
    while (offset < data.length) {
      const current = body ?? header;
      const length = Math.min(data.length - offset, current.length - filled);
      current.set(data.subarray(offset, offset + length), filled);
      offset += length;
      filled += length;
      if (filled < current.length) continue;
      filled = 0;
      if (!body) {
        const size = header.readUInt32BE();
        if (size === 0 || size > maxFrameSize) throw new Error("Invalid gateway frame length.");
        body = Buffer.alloc(size);
      } else {
        const value: unknown = JSON.parse(decoder.decode(body));
        body = undefined;
        yield value;
      }
    }
  };
};

export const matchesGateway = (
  value: unknown,
  address: GatewayAddress,
): value is Record<string, unknown> & GatewayAddress & { version: 1 } =>
  typeof value === "object" &&
  value !== null &&
  "version" in value &&
  value.version === 1 &&
  "teamId" in value &&
  value.teamId === address.teamId &&
  "generation" in value &&
  value.generation === address.generation;

export const readGatewayHealth = (value: unknown, address: GatewayAddress) => {
  if (!matchesGateway(value, address)) return;
  return gatewayHealth.find((health) => health === value.health);
};

export const validText = (text: unknown): text is string =>
  typeof text === "string" && !!text.trim() && text.length <= maxSlackMessageLength;

export const readStreamAction = (value: unknown): SlackStreamAction | undefined => {
  if (!value || typeof value !== "object" || !("kind" in value)) return;
  if (
    value.kind === "start" &&
    "recipientId" in value &&
    typeof value.recipientId === "string" &&
    slackUserId.test(value.recipientId) &&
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
