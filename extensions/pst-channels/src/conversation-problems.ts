import { l10n } from "@pstdio/sdk/extensions";
import french from "../l10n/fr.json" with { type: "json" };

const missing = l10n(
  "conversations.sessionMissing",
  "The session is no longer available. Update the channel binding to start a new thread.",
);
const messages = {
  message_too_long: l10n(
    "conversations.tooLong",
    "The Slack message was too long. Shorten it or split it into messages of up to 12,000 characters.",
  ),
  missing_reply: l10n(
    "conversations.missingReply",
    "The session ended without a final text reply. Check the session before asking again.",
  ),
  session_not_found: missing,
  expired_submission_key: missing,
  idempotency_conflict: l10n(
    "conversations.conflict",
    "The saved request has changed. Check its session before retrying.",
  ),
  admission_refused: l10n(
    "conversations.admissionRefused",
    "Check the Slack binding's harness, model, and workspace. For Supervisor, use a harness that supports session-specific instructions.",
  ),
  target_unavailable: l10n(
    "conversations.targetUnavailable",
    "Choose an active session in Slack settings. For a Supervisor target, check that Supervisor is available on this device.",
  ),
  agent_off: l10n("conversations.agentOff", "Supervisor is off. Turn it on to accept new Slack messages."),
  request_failed: l10n("conversations.requestFailed", "The request did not complete. Check the session for details."),
  plan_note_failed: l10n(
    "conversations.planNoteFailed",
    "The request stopped, but Slack refused the note saying so below its early plan. Tell the thread that the plan was not finished.",
  ),
  execution_device_unavailable: l10n(
    "conversations.executionDeviceUnavailable",
    "The session is unavailable on the assigned device. Check the connection and the Slack binding.",
  ),
  binding_changed: l10n(
    "conversations.bindingChanged",
    "The Slack binding changed before this request could finish. Check the current binding.",
  ),
  delivery_uncertain: l10n(
    "conversations.deliveryUncertain",
    "Delivery could not be confirmed. Check the Slack thread before sending the reply again.",
  ),
  delivery_failed: l10n(
    "conversations.deliveryFailed",
    "The reply could not be delivered. Check the Slack connection.",
  ),
  delivery_abandoned: l10n("conversations.deliveryAbandoned", "The remaining reply delivery was stopped."),
  audience_unavailable: l10n(
    "conversations.audienceUnavailable",
    "This Slack thread’s audience could not be verified. Check the channel and the Slack app’s read permissions.",
  ),
  access_denied: l10n(
    "conversations.deliveryAccessDenied",
    "This conversation is no longer authorized to send replies. Check the Slack binding.",
  ),
  platform_rejected: l10n(
    "conversations.deliveryRejected",
    "Slack rejected the reply. Check the connection and the app’s permissions in the channel.",
  ),
  rate_limited: l10n(
    "conversations.deliveryRateLimited",
    "Slack limited how many replies could be sent. Check the Slack thread.",
  ),
  files_scope: l10n(
    "conversations.filesScope",
    "Slack denied file access. Ask the app owner to grant files:read and reinstall the Slack app, then share the files again.",
  ),
  files_unavailable: l10n(
    "conversations.filesUnavailable",
    "Some Slack files were not attached. The request names each one and the reason. Check the file types and sizes, and that the Slack app has the files:read scope.",
  ),
  retry_window_expired: l10n(
    "conversations.deliveryRetryExpired",
    "The time allowed to retry this delivery expired. Check the Slack thread.",
  ),
};
const frenchMessages: Readonly<Record<string, string>> = french;

const problemText = (code: string, locale?: string) => {
  if (!Object.hasOwn(messages, code)) return;
  const message = messages[code as keyof typeof messages];
  const translation = locale?.toLowerCase().split("-")[0] === "fr" ? frenchMessages[message.$l10n] : undefined;
  return translation ?? message.default;
};

/** A request can carry several space-separated problem codes, such as a failure and skipped files. */
export const conversationProblem = (diagnostic: unknown, locale?: string) => {
  if (typeof diagnostic !== "string") return null;
  const text = diagnostic
    .split(" ")
    .map((code) => problemText(code, locale))
    .filter(Boolean);
  return text.length ? text.join(" ") : null;
};
