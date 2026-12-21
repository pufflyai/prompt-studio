import type { ReplyFile } from "./contracts";
export type SlackTarget = {
  teamId: string;
  channelId: string;
  generation: number;
  threadTs?: string;
  botUserId?: string;
};
export type DeliveryAuthorization = boolean | "pending";
export type PostResult =
  | { kind: "delivered"; messageId: string; uploadTs?: string }
  | { kind: "rateLimited"; retryAfterMs: number }
  | { kind: "authorizationPending" }
  | { kind: "accessDenied" }
  | { kind: "rejected" }
  | { kind: "uncertain" };

export type SlackStreamAction =
  | { kind: "start"; recipientId: string; text: string }
  | { kind: "append"; messageId: string; text: string }
  | { kind: "stop"; messageId: string };

/** Session attachment limit enforced by the host. */
export const maxSlackFileBytes = 25 * 1024 * 1024;
/** Metadata comes from Slack's files.info. `data` is present only after a requested download. */
export type SlackFileResult =
  | { kind: "file"; name: string; mimeType: string | null; size: number; data?: Uint8Array }
  | { kind: "unavailable"; reason?: "missing_scope" }
  | { kind: "rateLimited"; retryAfterMs: number }
  | { kind: "retry" };

export type MessageReaction = { protect?: boolean; action: "add" | "remove"; emoji: string; messageTs: string };
export const emojiName = /^[a-z0-9_+-]{1,100}(?:::skin-tone-[2-6])?$/;
export interface DeliveryTransport {
  reaction?(
    input: MessageReaction & { target: SlackTarget; authorize: () => Promise<DeliveryAuthorization> },
  ): Promise<PostResult>;
  audience?(target: SlackTarget): Promise<DeliveryAuthorization>;
  post(input: {
    files?: ReplyFile[];
    target: SlackTarget;
    text: string;
    independent?: boolean;
    authorize?: () => Promise<DeliveryAuthorization>;
  }): Promise<PostResult>;
  stream?(input: {
    target: SlackTarget;
    action: SlackStreamAction;
    authorize?: () => Promise<DeliveryAuthorization>;
  }): Promise<PostResult>;
  /** Reads a Slack-hosted file. With maxBytes, also downloads it; the private URL and token stay in the gateway. */
  slackFile?(input: {
    target: SlackTarget;
    fileId: string;
    maxBytes?: number;
    authorize?: () => Promise<DeliveryAuthorization>;
  }): Promise<SlackFileResult>;
}

export function uploadTimestamp(value: object) {
  if ("uploadTs" in value && typeof value.uploadTs === "string" && slackMessageId.test(value.uploadTs))
    return { uploadTs: value.uploadTs };
  return {};
}

export const slackMessageId = /^\d{10,}\.\d{6}$/;
