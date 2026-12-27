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
// A sanity bound only. The frame and prompt budgets decide how many names are kept.
export const maxExtraFileNames = maxFileList - maxSlackFileRefs;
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

export type SharedFiles = { files: SlackFileRef[]; extraFileNames: string[]; extraFiles: number };

const payloadBytes = (text: string, { files, extraFileNames }: SharedFiles) =>
  Buffer.byteLength(JSON.stringify({ text, files, extraFileNames }));

// Keeps the ingress frame within its budget. Names go first, from the end; a
// nameless file is still listed by its Slack ID and the rest are counted.
const fitFileNames = (text: string, shared: SharedFiles): SharedFiles => {
  const extraFileNames = [...shared.extraFileNames];
  const files = [...shared.files];
  let { extraFiles } = shared;
  let bytes = payloadBytes(text, { files, extraFileNames, extraFiles });
  // A dropped name takes its JSON string and, unless it was the only one, a comma.
  for (let name = extraFileNames.pop(); name !== undefined; name = extraFileNames.pop()) {
    if (bytes <= maxIngressPayload) {
      extraFileNames.push(name);
      break;
    }
    bytes -= Buffer.byteLength(JSON.stringify(name)) + (extraFileNames.length ? 1 : 0);
    extraFiles++;
  }
  for (let index = files.length - 1; index >= 0 && bytes > maxIngressPayload; index--) {
    files[index] = { id: files[index]!.id };
    bytes = payloadBytes(text, { files, extraFileNames, extraFiles });
  }
  return { files, extraFileNames, extraFiles };
};

/** Reads Slack file references. Returns undefined for a malformed list. */
export const readSlackFiles = (value: unknown): SharedFiles | undefined => {
  if (value === undefined) return { files: [], extraFileNames: [], extraFiles: 0 };
  if (!Array.isArray(value) || value.length > maxFileList) return;
  const files: SlackFileRef[] = [];
  const extraFileNames: string[] = [];
  const seen = new Set<string>();
  let extraFiles = 0;
  for (const candidate of value) {
    const file = object(candidate);
    if (!file || typeof file.id !== "string" || !slackFileId.test(file.id)) return;
    if (seen.has(file.id)) continue;
    seen.add(file.id);
    const name = slackFileName(file.name) ?? slackFileName(file.title);
    if (files.length < maxSlackFileRefs) files.push(name ? { id: file.id, name } : { id: file.id });
    else if (extraFileNames.length < maxExtraFileNames) extraFileNames.push(name ?? file.id);
    else extraFiles++;
  }
  return { files, extraFileNames, extraFiles };
};

export const validInboundBody = (text: unknown, shared: SharedFiles) =>
  typeof text === "string" &&
  (!!text.trim() || shared.files.length > 0) &&
  text.length <= maxInboundLength &&
  payloadBytes(text, shared) <= maxIngressPayload;

export const fileFields = ({ files, extraFileNames, extraFiles }: SharedFiles) => ({
  ...(files.length ? { files } : {}),
  ...(extraFileNames.length ? { extraFileNames } : {}),
  ...(extraFiles ? { extraFiles } : {}),
});

const messageBody = (event: Record<string, unknown>, botUserId: string) => {
  const read = readSlackFiles(event.files);
  const text = event.text ?? (read?.files.length ? "" : undefined);
  if (!read || typeof text !== "string" || (!text.trim() && !read.files.length)) return;
  const shared = text.length <= maxInboundLength ? fitFileNames(text, read) : undefined;
  // Preserve only the mention needed for source authorization on an oversized request.
  const mention = `<@${botUserId}>`;
  return shared && validInboundBody(text, shared)
    ? { text, ...fileFields(shared) }
    : { tooLong: true as const, text: text.includes(mention) ? mention : "[too long]" };
};

export const readSlackMessage = (body: unknown, installation: SlackInstallation): SlackMessage | undefined => {
  const payload = object(body);
  if (!payload || !authorizedInstallation(payload, installation)) return;
  const event = object(payload.event);
  if (!event || event.bot_id != null || event.bot_profile != null) return;
  // Broadcast replies carry a copy of the root. Only process the reply itself.
  if (event.subtype === "thread_broadcast") {
    if (!event.thread_ts || event.thread_ts === event.ts) return;
  } else if (event.subtype != null && event.subtype !== "file_share") return;
  if (event.user_team != null && event.user_team !== installation.teamId) return;
  const { event_id: eventId } = payload;
  const { channel: channelId, user: senderId, ts: messageTs, type: kind } = event;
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
    !slackMessageId.test(threadTs)
  )
    return;
  const content = messageBody(event, installation.botUserId);
  if (!content) return;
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
    ...content,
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
