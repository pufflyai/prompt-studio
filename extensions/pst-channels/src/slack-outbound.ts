import { createSlackAdapter } from "@chat-adapter/slack";
import { ErrorCode, type Logger, LogLevel, WebClient, type WebClientOptions } from "@slack/web-api";
import { Chat, ConsoleLogger } from "chat";
import { type DeliveryAuthorization, type DeliveryTransport, type PostResult, slackMessageId } from "./delivery";
import { slackChannelId } from "./gateway-protocol";
import { SlackState } from "./slack-state";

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

export const openSlackOutbound = async ({
  apiUrl,
  stateRoot,
  teamId,
  token,
}: {
  apiUrl?: string;
  stateRoot: string;
  teamId: string;
  token: string | undefined;
}): Promise<DeliveryTransport & { botUserId: string; close(): Promise<void> }> => {
  if (!token?.startsWith("xoxb-")) {
    throw new SlackConnectionError("credential_unavailable", "Grant a Slack bot token to start this connection.");
  }
  const client = new WebClient(token, { ...webClientOptions, slackApiUrl: apiUrl });
  const auth = await client.auth.test().catch((error: unknown) => {
    const code = errorCode(error);
    throw code === ErrorCode.PlatformError
      ? new SlackConnectionError("credential_unavailable", "Slack did not accept the bot token.")
      : new SlackConnectionError("offline", "Could not reach Slack.");
  });
  if (!auth.user_id || auth.team_id !== teamId || auth.is_enterprise_install === true) {
    throw new SlackConnectionError("wrong_workspace", "The token must belong to this Slack workspace.");
  }

  const adapter = createSlackAdapter({
    apiUrl,
    mode: "webhook",
    webhookVerifier: async () => null,
    botToken: token,
    botUserId: auth.user_id,
    logger: new ConsoleLogger("silent"),
    webClientOptions,
  });
  const state = new SlackState(stateRoot);
  const chat = new Chat({ adapters: { slack: adapter }, state, userName: "Prompt Studio", logger: "silent" });
  try {
    await chat.initialize();
  } catch {
    await state.disconnect();
    throw new SlackConnectionError("offline", "Could not open Slack adapter state.");
  }

  const allowsThreadReply = async (id: string) => {
    const { channel } = await client.conversations.info({ channel: id });
    return (
      channel?.id === id &&
      channel.is_ext_shared === false &&
      channel.is_pending_ext_shared !== true &&
      (!channel.context_team_id || channel.context_team_id === teamId) &&
      !channel.shared_team_ids?.some((team) => team !== teamId) &&
      !channel.pending_connected_team_ids?.length
    );
  };
  // An unsuccessful lookup cannot have posted anything. Retry a transient
  // lookup within the existing delivery window without exposing reply text.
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
  const checkWrite = async (channel: string, authorize?: () => Promise<DeliveryAuthorization>) => {
    const unavailable = await checkThread(channel);
    if (unavailable || !authorize) return unavailable;
    const permission = await authorize().catch(() => "pending" as const);
    if (permission === "pending") return { kind: "authorizationPending" } as const;
    if (!permission) return { kind: "accessDenied" } as const;
  };

  return {
    botUserId: auth.user_id,
    close: () => chat.shutdown(),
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
      const unavailable = await checkWrite(channel, authorize);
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
    async post({ target, text, authorize }): Promise<PostResult> {
      if (
        target.teamId !== teamId ||
        !slackChannelId.test(target.channelId) ||
        (target.threadTs !== undefined && !slackMessageId.test(target.threadTs)) ||
        !text.trim() ||
        text.length > 3000
      ) {
        return { kind: "rejected" };
      }
      if (target.threadTs) {
        if (target.botUserId !== auth.user_id) return { kind: "accessDenied" };
        const unavailable = await checkWrite(target.channelId, authorize);
        if (unavailable) return unavailable;
      }
      try {
        const thread = adapter.encodeThreadId({ channel: target.channelId, threadTs: target.threadTs ?? "" });
        const receipt = await adapter.postMessage(thread, { markdown: text });
        return slackMessageId.test(receipt.id) ? { kind: "delivered", messageId: receipt.id } : { kind: "uncertain" };
      } catch (error) {
        return postFailure(error);
      }
    },
  };
};

const definitiveRejection = new Set([
  "channel_not_found",
  "channel_type_not_supported",
  "cannot_reply_to_message",
  "restricted_action_read_only_channel",
  "not_in_channel",
  "is_archived",
  "invalid_auth",
  "account_inactive",
  "token_revoked",
  "missing_scope",
  "no_permission",
  "msg_too_long",
  "no_text",
  "restricted_action_thread_locked",
  "message_not_in_streaming_state",
]);

const errorCode = (error: unknown) => (error && typeof error === "object" && "code" in error ? error.code : undefined);

const postFailure = (error: unknown): PostResult => {
  const code = errorCode(error);
  if (!error || typeof error !== "object") return { kind: "uncertain" };
  if (code === ErrorCode.RateLimitedError || code === "RATE_LIMITED") {
    const after = "retryAfter" in error ? error.retryAfter : undefined;
    if (typeof after === "number" && Number.isFinite(after) && after >= 0) {
      return { kind: "rateLimited", retryAfterMs: after * 1000 };
    }
    return { kind: "rateLimited", retryAfterMs: 0 };
  }

  // Only a documented rejection from Slack is safe to classify as a definite failure.
  const response = "data" in error ? error.data : undefined;
  if (
    code === ErrorCode.PlatformError &&
    response &&
    typeof response === "object" &&
    "error" in response &&
    typeof response.error === "string" &&
    definitiveRejection.has(response.error)
  ) {
    return { kind: "rejected" };
  }
  return { kind: "uncertain" };
};
