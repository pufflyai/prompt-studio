export const slackTokenVariable = "CHANNELS_SLACK_BOT_TOKEN";
export const slackTeamId = /^T[A-Z0-9]{2,40}$/;
export const slackUserId = /^[UW][A-Z0-9]{2,40}$/;
export const slackChannelId = /^[CDG][A-Z0-9]{2,40}$/;
export const maxSlackMessageLength = 3000;

export type GatewayAddress = { teamId: string; generation: number };
export const matchesGateway = (frame: unknown, address: GatewayAddress): frame is Record<string, unknown> =>
  !!frame &&
  typeof frame === "object" &&
  "teamId" in frame &&
  frame.teamId === address.teamId &&
  "generation" in frame &&
  frame.generation === address.generation;
