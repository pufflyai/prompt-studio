import { slackMessageId } from "./delivery";
import { slackChannelId, slackUserId } from "./gateway-protocol";

export type SlackInstallation = { teamId: string; appId: string; botUserId: string };
export type SlackMessage = {
  appId: string;
  botUserId: string;
  teamId: string;
  channelId: string;
  senderId: string;
  eventId: string;
  messageTs: string;
  threadTs: string;
  kind: "message" | "app_mention";
  text: string;
};
export type IngressDisposition = "persisted" | "ignored" | "retry";

const slackEventId = /^Ev[A-Za-z0-9]{2,64}$/;
export const maxInboundLength = 12_000;
export const slackAppId = /^A[A-Z0-9]{2,40}$/;
export const slackAppTokenVariable = "CHANNELS_SLACK_APP_TOKEN";
const object = (value: unknown) =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

const authorizedInstallation = (payload: Record<string, unknown>, installation: SlackInstallation) => {
  if (
    payload.type !== "event_callback" ||
    payload.team_id !== installation.teamId ||
    payload.api_app_id !== installation.appId ||
    payload.is_ext_shared_channel === true ||
    payload.is_enterprise_install === true ||
    (payload.context_team_id != null && payload.context_team_id !== installation.teamId)
  )
    return false;
  return (
    Array.isArray(payload.authorizations) &&
    payload.authorizations.some((candidate) => {
      const authorization = object(candidate);
      return (
        authorization?.team_id === installation.teamId &&
        authorization.user_id === installation.botUserId &&
        authorization.is_bot === true &&
        authorization.is_enterprise_install !== true
      );
    })
  );
};

export const readSlackMessage = (body: unknown, installation: SlackInstallation): SlackMessage | undefined => {
  const payload = object(body);
  if (!payload || !authorizedInstallation(payload, installation)) return;
  const event = object(payload.event);
  if (!event || event.subtype != null || event.bot_id != null || event.bot_profile != null) return;
  if (event.user_team != null && event.user_team !== installation.teamId) return;
  const { event_id: eventId } = payload;
  const { channel: channelId, user: senderId, ts: messageTs, type: kind, text } = event;
  const threadTs = event.thread_ts ?? messageTs;
  if (
    (kind !== "message" && kind !== "app_mention") ||
    typeof eventId !== "string" ||
    !slackEventId.test(eventId) ||
    typeof channelId !== "string" ||
    !slackChannelId.test(channelId) ||
    typeof senderId !== "string" ||
    !slackUserId.test(senderId) ||
    senderId === installation.botUserId ||
    typeof messageTs !== "string" ||
    !slackMessageId.test(messageTs) ||
    typeof threadTs !== "string" ||
    !slackMessageId.test(threadTs) ||
    typeof text !== "string" ||
    !text.trim() ||
    text.length > maxInboundLength ||
    Buffer.byteLength(JSON.stringify(text)) > 48 * 1024
  )
    return;
  return {
    appId: installation.appId,
    botUserId: installation.botUserId,
    teamId: installation.teamId,
    channelId,
    senderId,
    eventId,
    messageTs,
    threadTs,
    kind,
    text,
  };
};

export const acknowledgeSlackEvent = async (
  body: unknown,
  installation: SlackInstallation,
  ingest: (message: SlackMessage) => Promise<IngressDisposition>,
  ack: () => Promise<unknown>,
) => {
  const message = readSlackMessage(body, installation);
  const disposition = message ? await ingest(message) : "ignored";
  if (disposition !== "retry") await ack();
};
