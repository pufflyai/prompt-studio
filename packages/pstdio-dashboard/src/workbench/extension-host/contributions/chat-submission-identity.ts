import type { SessionMessage } from "@pstdio/ui/chat-ui";
import type { ChatPendingSubmission } from "./chat-pending-submission";

export const chatMessageIdentity = (message: SessionMessage) => message.animationKey ?? message.id;
export const hasDeliveredChatMessage = (
  messages: SessionMessage[],
  deliveryId: string,
  attachments: ReadonlyArray<{ id: string }> = [],
) => {
  const matching = messages.filter((message) => message.id === deliveryId && message.role === "user");
  if (matching.length !== 1) return false;
  const files = new Set(matching[0].parts.flatMap((part) => (part.type === "file" ? [part.fileId] : [])));
  return attachments.every(({ id }) => files.has(id));
};

const matchesSubmittedChatMessage = (item: ChatPendingSubmission, message: SessionMessage) => {
  return (
    message.role === "user" &&
    !item.knownMessages.has(message.id) &&
    !item.knownMessages.has(chatMessageIdentity(message)) &&
    message.parts
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n") === item.text &&
    message.parts.filter((part) => part.type === "file").length === item.attachments.length &&
    item.attachments.every((file) =>
      message.parts.some(
        (part) => part.type === "file" && (part.fileId === file.id || Boolean(file.url && part.url === file.url)),
      ),
    )
  );
};

/** Both destinations claim echoes in submission order, using normalized identities across harness ID changes. */
export const claimSubmittedChatMessages = (
  messages: SessionMessage[],
  pending: ChatPendingSubmission[],
  claims: Map<string, string>,
) => {
  // Exact delivery receipts take precedence over other submissions that happen to use the same text.
  for (const item of pending) {
    if (!item.direct || !item.deliveryId || !hasDeliveredChatMessage(messages, item.deliveryId, item.attachments))
      continue;
    const echo = messages.find((message) => message.role === "user" && message.id === item.deliveryId);
    if (echo) claims.set(chatMessageIdentity(echo), item.message.id);
  }
  // The canonical stream can deliver a direct send before its response supplies the delivery ID.
  const unidentifiedDirect = pending.filter((item) => item.direct && !item.deliveryId);
  for (const item of pending) {
    if (item.direct || (item.queue && !item.accepted && !item.echoed && !item.failure)) continue;
    const echo = messages.find((message) => {
      const owner = claims.get(chatMessageIdentity(message));
      return (
        (!owner || owner === item.message.id) &&
        matchesSubmittedChatMessage(item, message) &&
        !unidentifiedDirect.some((direct) => matchesSubmittedChatMessage(direct, message))
      );
    });
    if (echo) claims.set(chatMessageIdentity(echo), item.message.id);
  }
};
