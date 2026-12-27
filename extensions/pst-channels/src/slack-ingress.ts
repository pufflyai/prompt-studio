/** A Slack-hosted file reference. Download details stay in the gateway, which reads them from Slack. */
export type SlackFileRef = { id: string; name?: string };
export type SlackMessage = {
  appId: string;
  botUserId: string;
  teamId: string;
  channelId: string;
  senderId: string;
  senderName?: string;
  eventId: string;
  messageTs: string;
  threadTs: string;
  kind: "message" | "app_mention";
  text: string;
  tooLong?: true;
  files?: SlackFileRef[];
  /** Names of files shared beyond the listed references. They are named, not attached. */
  extraFileNames?: string[];
  /** Files beyond those that could be named within the frame budget. */
  extraFiles?: number;
};
export type IngressDisposition = "persisted" | "ignored" | "retry";

export const slackAppId = /^A[A-Z0-9]{2,40}$/;
export const slackAppTokenVariable = "CHANNELS_SLACK_APP_TOKEN";
