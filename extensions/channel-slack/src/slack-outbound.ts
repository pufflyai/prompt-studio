import { setTimeout as sleep } from "node:timers/promises";
import { createSlackAdapter } from "@chat-adapter/slack";
import { type Logger, LogLevel, WebClient, type WebClientOptions } from "@slack/web-api";
import { Chat, ConsoleLogger } from "chat";
import {
  type DeliveryAuthorization,
  type DeliveryTransport,
  maxSlackFileBytes,
  type PostResult,
  type SlackFileResult,
  type SlackTarget,
  slackMessageId,
} from "./delivery";
import { slackChannelId } from "./gateway-protocol";
import type { Reaction } from "./gateway-reactions";
import { migrateMarkers, reactionMarkers } from "./reaction-markers";
import { credentialRejected, fileFailure, postFailure } from "./slack-errors";
import { slackFileId, slackFileName } from "./slack-ingress";
import { addEyes, removeEyes } from "./slack-reactions";
import { SlackState } from "./slack-state";
import { uploadReply, validUploads } from "./slack-upload";

export const slackLogger: Logger = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  setLevel() {},
  setName() {},
  getLevel: () => LogLevel.ERROR,
};

const webClientOptions: WebClientOptions = {
  logger: slackLogger,
  timeout: 8000,
  retryConfig: { retries: 0 },
  rejectRateLimitedCalls: true,
};

export class SlackConnectionError extends Error {
  constructor(
    readonly code: "credential_unavailable" | "wrong_workspace" | "offline",
    message: string,
  ) {
    super(message);
  }
}

const slackFileOrigin = "https://files.slack.com";
const fileDownloadTimeoutMs = 90_000;
// Slack-hosted uploads and text snippets. Canvases, lists, posts, external and deleted files are excluded.
const downloadableModes = new Set(["hosted", "snippet"]);

// Reads at most the reported size. Leaving the loop early cancels the response body.
const readBounded = async (response: Response, size: number, signal: AbortSignal) => {
  if (!response.body) return;
  const chunks: Uint8Array[] = [];
  let received = 0;
  for await (const chunk of response.body) {
    received += chunk.length;
    if (received > size || signal.aborted) return;
    chunks.push(chunk);
  }
  return received === size ? Buffer.concat(chunks, received) : undefined;
};

type SlackFileInfo = NonNullable<Awaited<ReturnType<WebClient["files"]["info"]>>["file"]>;
const slackFileMetadata = (file: SlackFileInfo) => {
  const { size } = file;
  if (file.is_external === true || !downloadableModes.has(file.mode ?? "")) return;
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0) return;
  const mimeType = file.mimetype?.split(";")[0]?.trim().toLowerCase();
  return {
    kind: "file" as const,
    name: slackFileName(file.name) ?? slackFileName(file.title) ?? String(file.id),
    mimeType: mimeType && /^[\w.+-]+\/[\w.+-]+$/.test(mimeType) ? mimeType : null,
    size,
    url: file.url_private_download ?? file.url_private,
  };
};

type FileAccess = { origin: string; timeoutMs: number };

const downloadFile = async (url: unknown, size: number, token: string, files: FileAccess) => {
  if (typeof url !== "string" || !URL.canParse(url) || new URL(url).origin !== files.origin) return;
  const signal = AbortSignal.timeout(files.timeoutMs);
  // The bot token goes only to Slack's file host, and a redirect could forward it elsewhere.
  const response = await fetch(url, { headers: { authorization: `Bearer ${token}` }, redirect: "manual", signal });
  if (response.status === 429) {
    await response.body?.cancel();
    const after = Number(response.headers.get("retry-after"));
    return { kind: "rateLimited", retryAfterMs: Number.isFinite(after) && after >= 0 ? after * 1000 : 0 } as const;
  }
  if (response.status >= 500 || response.status === 408) {
    await response.body?.cancel();
    return { kind: "retry" } as const;
  }
  const declared = response.headers.get("content-length");
  if (response.status !== 200 || (declared !== null && Number(declared) !== size)) {
    await response.body?.cancel();
    return;
  }
  // Slack answers a token without files:read with a sign-in page, so the byte count must match.
  return readBounded(response, size, signal);
};

const slackFileReader =
  (client: WebClient, token: string, teamId: string, files: FileAccess) =>
  async ({
    target,
    fileId,
    maxBytes,
    authorize,
  }: Parameters<NonNullable<DeliveryTransport["slackFile"]>>[0]): Promise<SlackFileResult> => {
    if (target.teamId !== teamId || !slackFileId.test(fileId)) return { kind: "unavailable" };
    try {
      const { file } = await client.files.info({ file: fileId, count: 1 });
      const found = file?.id === fileId ? slackFileMetadata(file) : undefined;
      if (!found) return { kind: "unavailable" };
      // The private URL stays here. Only metadata and bytes cross to the worker.
      const { url, ...metadata } = found;
      if (maxBytes === undefined) return metadata;
      if (metadata.size > Math.min(maxBytes, maxSlackFileBytes)) return { kind: "unavailable" };
      // files.info runs again for the private URL. Recheck the accepted source after that lookup.
      if (authorize && (await authorize()) !== true) return { kind: "retry" };
      const data = await downloadFile(url, metadata.size, token, files).catch(() => ({ kind: "retry" as const }));
      if (!data) return { kind: "unavailable" };
      return "kind" in data ? data : { ...metadata, data };
    } catch (error) {
      return fileFailure(error);
    }
  };

export const openSlackOutbound = async ({
  apiUrl,
  files = { origin: slackFileOrigin, timeoutMs: fileDownloadTimeoutMs },
  stateRoot,
  teamId,
  token,
}: {
  apiUrl?: string;
  /** Test seam for the loopback download server. */
  files?: FileAccess;
  stateRoot: string;
  teamId: string;
  token: string | undefined;
}): Promise<
  DeliveryTransport & {
    botUserId: string;
    statusAudience: (channel: string) => Promise<boolean>;
    statusMarkers: ReturnType<typeof reactionMarkers>;
    setStatus: (channel: string, thread: string, working: boolean) => Promise<unknown>;
    react: Reaction;
    recoverReactions: ReturnType<typeof reactionMarkers>["recover"];
    close(): Promise<void>;
  }
> => {
  if (!token?.startsWith("xoxb-")) {
    throw new SlackConnectionError("credential_unavailable", "Grant a Slack bot token to start this connection.");
  }
  const client = new WebClient(token, { ...webClientOptions, slackApiUrl: apiUrl });
  const auth = await client.auth.test().catch((error: unknown) => {
    throw credentialRejected(error)
      ? new SlackConnectionError("credential_unavailable", "Slack did not accept the bot token.")
      : new SlackConnectionError("offline", "Could not reach Slack.");
  });
  if (!auth.user_id || auth.team_id !== teamId || auth.is_enterprise_install === true) {
    throw new SlackConnectionError("wrong_workspace", "The token must belong to this Slack workspace.");
  }

  // Keep slow reactions out of the reply and audience lookup request queue.
  const reactionClient = new WebClient(token, { ...webClientOptions, slackApiUrl: apiUrl });
  const statusClient = new WebClient(token, { ...webClientOptions, slackApiUrl: apiUrl });
  let statusRetryAt = 0;
  const locales = new Map<string, string>();
  const adapter = createSlackAdapter({
    apiUrl,
    mode: "webhook",
    webhookVerifier: async () => null,
    botToken: token,
    botUserId: auth.user_id,
    logger: new ConsoleLogger("silent"),
    webClientOptions,
  });
  await migrateMarkers(stateRoot, teamId, auth.user_id);
  const state = new SlackState(stateRoot);
  const chat = new Chat({ adapters: { slack: adapter }, state, userName: "Prompt Studio", logger: "silent" });
  try {
    await chat.initialize();
  } catch {
    await state.disconnect();
    throw new SlackConnectionError("offline", "Could not open Slack adapter state.");
  }

  const shutdown = new AbortController();
  const markers = reactionMarkers(stateRoot, teamId, auth.user_id);
  const allowsThreadReply = async (id: string, lookup = client) => {
    const { channel } = await lookup.conversations.info({ channel: id, include_locale: true });
    if (channel?.id === id) {
      locales.delete(id);
      // One entry per possible pending conversation, scoped to this bot process.
      if (locales.size >= 100) locales.delete(locales.keys().next().value!);
      if (channel.locale) locales.set(id, channel.locale);
    }
    return (
      channel?.id === id &&
      channel.is_ext_shared === false &&
      channel.is_pending_ext_shared !== true &&
      (!channel.context_team_id || channel.context_team_id === teamId) &&
      !channel.shared_team_ids?.some((team) => team !== teamId) &&
      !channel.pending_connected_team_ids?.length
    );
  };
  let nextLookupAt = 0;
  const checkThread = async (channel: string): Promise<PostResult | undefined> => {
    const remaining = nextLookupAt - Date.now();
    if (remaining > 0) return { kind: "rateLimited", retryAfterMs: remaining };
    try {
      if (!(await allowsThreadReply(channel))) return { kind: "rejected" };
    } catch (error) {
      const failure = postFailure(error);
      if (failure.kind === "rateLimited") nextLookupAt = Math.max(nextLookupAt, Date.now() + failure.retryAfterMs);
      return failure.kind === "uncertain" ? { kind: "rateLimited", retryAfterMs: 0 } : failure;
    }
  };
  const checkWrite = async (
    target: SlackTarget,
    authorize?: () => Promise<DeliveryAuthorization>,
    independent = false,
  ) => {
    // Independent destinations need only chat:write. Always recheck local permission.
    const unavailable = independent && !target.threadTs ? undefined : await checkThread(target.channelId);
    if (unavailable || !authorize) return unavailable;
    const permission = await authorize().catch(() => "pending" as const);
    if (permission === "pending") return { kind: "authorizationPending" } as const;
    if (!permission) return { kind: "accessDenied" } as const;
  };

  const slackFile = slackFileReader(client, token, teamId, files);

  return {
    botUserId: auth.user_id,
    slackFile,
    close() {
      shutdown.abort();
      return chat.shutdown();
    },
    statusAudience: (id) => allowsThreadReply(id, statusClient),
    statusMarkers: reactionMarkers(stateRoot, teamId, auth.user_id, "status"),
    async setStatus(channel_id, thread_ts, working) {
      if (Date.now() < statusRetryAt)
        throw Object.assign(new Error("Slack thread status is rate limited."), {
          code: "RATE_LIMITED",
          retryAfter: (statusRetryAt - Date.now()) / 1000,
        });
      const thinking = /^fr($|[-_])/i.test(locales.get(channel_id) ?? "") ? "réfléchit…" : "is thinking…";
      try {
        await statusClient.assistant.threads.setStatus({
          channel_id,
          thread_ts,
          status: working ? thinking : "",
          ...(working ? { loading_messages: [thinking] } : {}),
        });
      } catch (error) {
        const failure = postFailure(error);
        if (failure.kind === "rateLimited") statusRetryAt = Math.max(statusRetryAt, Date.now() + failure.retryAfterMs);
        throw error;
      }
    },
    recoverReactions: markers.recover,
    async react(action, channel, timestamp, warn) {
      const args = { channel, timestamp, name: "eyes" };
      if (action === "add") {
        if (shutdown.signal.aborted || (await markers.owns(channel, timestamp).catch(() => false))) return;
        return addEyes(reactionClient, args, markers, warn);
      }
      const removed = await removeEyes(
        reactionClient,
        args,
        (ms) => sleep(ms, undefined, { signal: shutdown.signal }),
        () => markers.owns(channel, timestamp),
        warn,
      );
      if (removed) await markers.forget(channel, timestamp);
    },
    async audience(target) {
      if (target.botUserId !== auth.user_id) return false;
      const result = await checkThread(target.channelId);
      if (!result) return true;
      return result.kind === "rejected" ? false : "pending";
    },
    async stream({ target, action, authorize }): Promise<PostResult> {
      const { channelId: channel, threadTs } = target;
      if (target.teamId !== teamId || !slackChannelId.test(channel) || !threadTs || !slackMessageId.test(threadTs))
        return { kind: "rejected" };
      if (target.botUserId !== auth.user_id) return { kind: "accessDenied" };
      const unavailable = await checkWrite(target, authorize);
      if (unavailable) return unavailable;
      try {
        if (action.kind === "start") {
          const result = await client.chat.startStream({
            channel,
            thread_ts: threadTs,
            recipient_team_id: teamId,
            recipient_user_id: action.recipientId,
            markdown_text: action.text,
          });
          return result.ts && slackMessageId.test(result.ts)
            ? { kind: "delivered", messageId: result.ts }
            : { kind: "uncertain" };
        }
        const { messageId: ts } = action;
        if (action.kind === "append") await client.chat.appendStream({ channel, ts, markdown_text: action.text });
        else await client.chat.stopStream({ channel, ts });
        return { kind: "delivered", messageId: ts };
      } catch (error) {
        return postFailure(error);
      }
    },
    async post({ target, text, files: uploads, authorize, independent }): Promise<PostResult> {
      if (!validPost(target, teamId, text, authorize, uploads)) return { kind: "rejected" };
      if (target.threadTs || authorize) {
        if (target.threadTs && target.botUserId !== auth.user_id) return { kind: "accessDenied" };
        const unavailable = await checkWrite(target, authorize, independent);
        if (unavailable) return unavailable;
      }
      try {
        if (uploads && target.threadTs) {
          return await uploadReply(client, files, uploads, target.channelId, target.threadTs, text, () =>
            checkWrite(target, authorize),
          );
        }
        const thread = adapter.encodeThreadId({ channel: target.channelId, threadTs: target.threadTs ?? "" });
        // Delivered text arrives with its links rewritten.
        const receipt = await adapter.postMessage(thread, { markdown: text });
        return slackMessageId.test(receipt.id) ? { kind: "delivered", messageId: receipt.id } : { kind: "uncertain" };
      } catch (error) {
        return postFailure(error);
      }
    },
  };
};

const validPost = (target: SlackTarget, teamId: string, text: string, authorize: unknown, uploads: unknown) =>
  target.teamId === teamId &&
  slackChannelId.test(target.channelId) &&
  (target.threadTs === undefined || slackMessageId.test(target.threadTs)) &&
  !!text.trim() &&
  text.length <= 3000 &&
  (uploads === undefined || (!!target.threadTs && !!authorize && validUploads(uploads)));
