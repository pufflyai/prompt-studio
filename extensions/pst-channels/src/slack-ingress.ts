import { slackMessageId } from "./delivery";
import { slackChannelId, slackUserId } from "./gateway-protocol";

export type SlackInstallation = { teamId: string; appId: string; botUserId: string };
/** A Slack-hosted file reference. Download details stay in the gateway, which reads them from Slack. */
export type SlackFileRef = { id: string; name?: string };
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
  files?: SlackFileRef[];
  /** Files shared beyond the listed references. They are counted, not attached. */
  extraFiles?: number;
};
export type IngressDisposition = "persisted" | "ignored" | "retry";

const slackEventId = /^Ev[A-Za-z0-9]{2,64}$/;
export const maxInboundLength = 12_000;
export const slackAppId = /^A[A-Z0-9]{2,40}$/;
export const slackAppTokenVariable = "CHANNELS_SLACK_APP_TOKEN";
export const slackFileId = /^F[A-Z0-9]{2,40}$/;
// Slack allows up to ten files per message. Keep a few more references so a
// larger share can still be named. Any beyond them are counted.
export const maxSlackFileRefs = 20;
const maxFileNameLength = 120;
const maxFileList = 1000;
const maxIngressPayload = 56 * 1024;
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

export const slackFileName = (value: unknown) => {
  if (typeof value !== "string") return;
  // File names are external input. Keep them on one line in the prompt.
  const name = value
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const characters = [...name];
  if (characters.length <= maxFileNameLength) return name || undefined;
  // The extension decides the attachment type, so shorten only the stem. Without
  // a dot, the tail of an overlong extension cannot match a supported one.
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? [...name.slice(dot + 1)].slice(-(maxFileNameLength / 2)).join("") : "";
  const suffix = extension ? `….${extension}` : "…";
  const stem = [...(dot > 0 ? name.slice(0, dot) : name)];
  return `${stem.slice(0, maxFileNameLength - [...suffix].length).join("")}${suffix}`;
};

/** Reads Slack file references. Returns undefined for a malformed list. */
export const readSlackFiles = (value: unknown): { files: SlackFileRef[]; extraFiles: number } | undefined => {
  if (value === undefined) return { files: [], extraFiles: 0 };
  if (!Array.isArray(value) || value.length > maxFileList) return;
  const files: SlackFileRef[] = [];
  const extra = new Set<string>();
  for (const candidate of value) {
    const file = object(candidate);
    if (!file || typeof file.id !== "string" || !slackFileId.test(file.id)) return;
    if (files.some(({ id }) => id === file.id)) continue;
    if (files.length === maxSlackFileRefs) {
      extra.add(file.id);
      continue;
    }
    const name = slackFileName(file.name) ?? slackFileName(file.title);
    files.push(name ? { id: file.id, name } : { id: file.id });
  }
  return { files, extraFiles: extra.size };
};

export const validInboundBody = (text: unknown, files: SlackFileRef[]) =>
  typeof text === "string" &&
  (!!text.trim() || files.length > 0) &&
  text.length <= maxInboundLength &&
  Buffer.byteLength(JSON.stringify({ text, files })) <= maxIngressPayload;

export const fileFields = ({ files, extraFiles }: { files: SlackFileRef[]; extraFiles: number }) => ({
  ...(files.length ? { files } : {}),
  ...(extraFiles ? { extraFiles } : {}),
});

export const readSlackMessage = (body: unknown, installation: SlackInstallation): SlackMessage | undefined => {
  const payload = object(body);
  if (!payload || !authorizedInstallation(payload, installation)) return;
  const event = object(payload.event);
  if (!event || event.bot_id != null || event.bot_profile != null) return;
  // Uploads arrive as file_share messages. Edits, deletions and other subtypes stay ignored.
  if (event.subtype != null && event.subtype !== "file_share") return;
  if (event.user_team != null && event.user_team !== installation.teamId) return;
  const { event_id: eventId } = payload;
  const { channel: channelId, user: senderId, ts: messageTs, type: kind } = event;
  const shared = readSlackFiles(event.files);
  const files = shared?.files;
  const text = event.text ?? (files?.length ? "" : undefined);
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
    !shared ||
    !files ||
    !validInboundBody(text, files)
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
    text: text as string,
    ...fileFields(shared),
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
