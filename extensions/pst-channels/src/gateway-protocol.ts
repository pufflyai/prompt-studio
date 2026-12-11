import type { Health } from "./store";

export const slackTokenVariable = "CHANNELS_SLACK_BOT_TOKEN";
export const slackTeamId = /^T[A-Z0-9]{2,40}$/;
export const slackChannelId = /^[CDG][A-Z0-9]{2,40}$/;

const gatewayHealth = ["verified", "credential_unavailable", "wrong_workspace", "offline"] as const satisfies Health[];
type GatewayHealth = (typeof gatewayHealth)[number];
export type GatewayFrame = { version: 1; teamId: string; generation: number; health: GatewayHealth };
const maxFrameSize = 1024;

export const encodeGatewayFrame = (data: GatewayFrame) => {
  const json = Buffer.from(JSON.stringify(data));
  if (json.length > maxFrameSize) throw new Error("Gateway frame exceeds the protocol limit.");
  const output = Buffer.alloc(4 + json.length);
  output.writeUInt32BE(json.length);
  json.copy(output, 4);
  return output;
};

export const gatewayFrameReader = (teamId: string, generation: number) => {
  let partial: Buffer = Buffer.alloc(0);
  let emitted = false;
  return (data: Uint8Array): GatewayFrame | undefined => {
    if (emitted || partial.length + data.length > maxFrameSize + 4) throw new Error("Unexpected gateway output.");
    partial = Buffer.concat([partial, data]);
    if (partial.length < 4) return;
    const length = partial.readUInt32BE();
    if (length === 0 || length > maxFrameSize) throw new Error("Invalid gateway frame length.");
    if (partial.length < 4 + length) return;
    if (partial.length !== 4 + length) throw new Error("Unexpected gateway output.");

    const frame: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(partial.subarray(4)));
    if (
      !frame ||
      typeof frame !== "object" ||
      !("version" in frame) ||
      frame.version !== 1 ||
      !("teamId" in frame) ||
      frame.teamId !== teamId ||
      !("generation" in frame) ||
      frame.generation !== generation ||
      !("health" in frame) ||
      !gatewayHealth.some((value) => value === frame.health)
    ) {
      throw new Error("Invalid gateway frame.");
    }
    emitted = true;
    return frame as GatewayFrame;
  };
};
