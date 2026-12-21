import { ErrorCode } from "@slack/web-api";
import type { PostResult, SlackFileResult } from "./delivery";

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

export const errorCode = (error: unknown) =>
  error && typeof error === "object" && "code" in error ? error.code : undefined;

export const platformError = (error: unknown) => {
  const data = error && typeof error === "object" && "data" in error ? error.data : undefined;
  return data && typeof data === "object" && "error" in data ? data.error : undefined;
};

const rejectedCredentials = new Set([
  "invalid_auth",
  "account_inactive",
  "token_revoked",
  "token_expired",
  "not_authed",
]);
export const credentialRejected = (error: unknown) => {
  const reason = platformError(error);
  return typeof reason === "string" && rejectedCredentials.has(reason);
};
export const postFailure = (error: unknown): PostResult => {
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
  const reason = platformError(error);
  if (code === ErrorCode.PlatformError && typeof reason === "string" && definitiveRejection.has(reason)) {
    return { kind: "rejected" };
  }
  return { kind: "uncertain" };
};

export const fileFailure = (error: unknown): SlackFileResult => {
  const code = errorCode(error);
  if (code === ErrorCode.PlatformError) {
    const reason = platformError(error);
    if (reason === "missing_scope") return { kind: "unavailable", reason: "missing_scope" };
    if (reason === "internal_error" || reason === "service_unavailable") return { kind: "retry" };
  }
  if (code === ErrorCode.RequestError) return { kind: "retry" };
  if (
    code === ErrorCode.HTTPError &&
    error &&
    typeof error === "object" &&
    "statusCode" in error &&
    typeof error.statusCode === "number" &&
    (error.statusCode === 408 || error.statusCode >= 500)
  )
    return { kind: "retry" };
  const failure = postFailure(error);
  return failure.kind === "rateLimited" ? failure : { kind: "unavailable" };
};

// The two external upload methods report file policy and validation errors separately
// from chat.postMessage. Unknown completion failures must still stay uncertain.
const uploadRejections = new Set([
  "access_denied",
  "accesslimited",
  "alt_txt_too_large",
  "blocked_file_type",
  "channels_limit_exceeded",
  "deprecated_endpoint",
  "ekm_access_denied",
  "enterprise_is_restricted",
  "file_not_found",
  "file_type_not_allowed",
  "file_upload_quota_exceeded",
  "file_upload_size_restricted",
  "file_uploads_disabled",
  "file_uploads_except_images_disabled",
  "invalid_arg_name",
  "invalid_arguments",
  "invalid_array_arg",
  "invalid_blocks",
  "invalid_channel",
  "invalid_charset",
  "invalid_form_data",
  "invalid_post_type",
  "method_deprecated",
  "missing_argument",
  "missing_post_type",
  "not_allowed_token_type",
  "not_authed",
  "org_login_required",
  "posting_to_channel_denied",
  "slack_connect_blocked_file_type",
  "slack_connect_clip_sharing_blocked",
  "slack_connect_file_upload_sharing_blocked",
  "snippet_too_large",
  "storage_limit_reached",
  "team_access_not_granted",
  "token_expired",
  "two_factor_setup_required",
  "unknown_snippet_type",
  "unknown_subtype",
  "user_is_external_guest",
]);
export const uploadFailure = (error: unknown): PostResult => {
  const reason = platformError(error);
  if (errorCode(error) === ErrorCode.PlatformError && typeof reason === "string" && uploadRejections.has(reason))
    return { kind: "rejected" };
  return postFailure(error);
};
