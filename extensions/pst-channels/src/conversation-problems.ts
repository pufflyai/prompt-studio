import { l10n } from "@pstdio/sdk/extensions";
import french from "../l10n/fr.json" with { type: "json" };

const missing = l10n(
  "conversations.sessionMissing",
  "The session is no longer available. Update the channel binding to start a new thread.",
);
const messages = {
  missing_reply: l10n("conversations.missingReply", "The session ended without a final text reply for this request."),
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
    "Check that a compatible Supervisor extension is installed and that the Slack channel is approved.",
  ),
  agent_off: l10n("conversations.agentOff", "Supervisor is off. Turn it on to accept new Slack messages."),
};
const frenchMessages: Readonly<Record<string, string>> = french;

export const conversationProblem = (diagnostic: unknown, locale?: string) => {
  if (typeof diagnostic !== "string" || !Object.hasOwn(messages, diagnostic)) return null;
  const message = messages[diagnostic as keyof typeof messages];
  const translation = locale?.toLowerCase().split("-")[0] === "fr" ? frenchMessages[message.$l10n] : undefined;
  return translation ?? message.default ?? null;
};
