import {
  applySessionMessagePatch,
  type ChatDraft,
  type ChatQueuedRequest,
  type ChatRendererAction,
} from "@pstdio/sdk/extensions";
import type { UnresolvedSubmissionError } from "@pstdio/ui";
import type { SessionMessage } from "@pstdio/ui/chat-ui";
import { createPendingChatQueuePresentation, identifyHeldDirectSends } from "./chat-pending-queue";
import { createChatSubmissionHistory } from "./chat-submission-history";
import { chatMessageIdentity, claimSubmittedChatMessages } from "./chat-submission-identity";

export const createChatPendingSubmission = (
  action: Extract<ChatRendererAction, { type: "submit" }>,
  messages: SessionMessage[],
  queued: ChatQueuedRequest[],
  queue: boolean,
  sequence = 0,
  direct = false,
) => ({
  sequence,
  queue,
  direct,
  deliveryId: undefined as string | undefined,
  uncertainDelivery: false,
  failure: undefined as string | undefined,
  unresolved: undefined as UnresolvedSubmissionError | undefined,
  failureDismissed: false,
  onQueueReceipt: undefined as (() => void) | undefined,
  /** A direct send's held queue row shows the server owns it, before the agent reads it. */
  onHeld: undefined as (() => void) | undefined,
  /** The composer before failed input returned to it; a late delivery restores it if nothing changed since. */
  returned: undefined as
    | { draftEdits: number; restore(changeDraft: (draft: Partial<ChatDraft>) => void): void }
    | undefined,
  echoed: false,
  values: action.values,
  knownMessages: new Set(messages.flatMap((message) => [message.id, chatMessageIdentity(message)])),
  accepted: false,
  text: action.text,
  attachments: action.attachments,
  knownQueued: new Set(queued.map((item) => item.id)),
  message: {
    id: `pending-${crypto.randomUUID()}`,
    role: "user" as const,
    parts: [
      { type: "text" as const, text: action.text },
      ...action.attachments.map((attachment) => ({
        type: "file" as const,
        fileId: attachment.id,
        filename: attachment.name,
        mediaType: attachment.mediaType,
        size: attachment.size,
        url: attachment.url ?? "",
      })),
    ],
  },
});
export type ChatPendingSubmission = ReturnType<typeof createChatPendingSubmission>;

const failedSubmissionMessages = (item: ChatPendingSubmission): SessionMessage[] => {
  if (item.direct || item.unresolved) return [];
  return [{ ...item.message, delivery: "unsent" }];
};

const pendingSubmissionMessages = (item: ChatPendingSubmission): SessionMessage[] => {
  // A direct send joins active work, so it shows at once without a new response placeholder. Until
  // the agent reads it, the running turn continues above it.
  if (item.direct) return item.uncertainDelivery ? [] : [{ ...item.message, delivery: "pending" }];
  return [item.message, { id: `${item.message.id}-loading`, role: "assistant", parts: [{ type: "loading" }] }];
};

/** Presentation is separate from canonical indexes so live patches never address optimistic rows. */
export const createChatSubmissionPresentation = () => {
  let previous: SessionMessage[] = [];
  let identities = new Map<
    string,
    { id: string; upstream: string; presentation: string; source: SessionMessage; displayed: SessionMessage }
  >();
  const history = createChatSubmissionHistory();
  const claimed = new Map<string, string>();
  const queuePresentation = createPendingChatQueuePresentation(claimed);
  const present = (
    messages: SessionMessage[],
    submitted: ChatPendingSubmission[] = [],
    queued: ChatQueuedRequest[] = [],
    live = false,
  ) => {
    const pending = identifyHeldDirectSends(submitted, queued);
    const canonical = applySessionMessagePatch(previous, { op: "replace", path: "/messages", value: messages }).map(
      (message, index) => {
        // An upstream normalizer may retain its optimistic ID when the harness confirms it.
        // Compose that identity with our already displayed receipt instead of replacing the row.
        const incoming = messages[index];
        const upstream = chatMessageIdentity(incoming);
        const known = identities.get(incoming.id) ?? identities.get(upstream);
        const retained =
          known &&
          (known.upstream === upstream ||
            known.id === upstream ||
            (!incoming.animationKey && known.id === incoming.id));
        if (!retained) return message;
        // A stream patch changes one canonical row. Preserve the other displayed rows,
        // including any local receipt identity, so their compiled views can be reused.
        if (known.source === incoming) return known.displayed;
        return chatMessageIdentity(message) === known.presentation
          ? message
          : { ...message, animationKey: known.presentation };
      },
    );
    const retained = new Set(canonical.map(chatMessageIdentity));
    for (const identity of claimed.keys()) if (!retained.has(identity)) claimed.delete(identity);
    const receipts = queuePresentation.transfer(queued, pending, canonical);
    const issued = new Map([...receipts, ...pending].map((item) => [item.message.id, item]));
    claimSubmittedChatMessages(
      canonical,
      [...issued.values()].filter((item) => !item.unresolved).sort((a, b) => a.sequence - b.sequence),
      claimed,
    );
    const queue = queuePresentation.present(queued, pending, canonical, live);
    const present = [...canonical, ...queue.held];
    const claimedNow = new Set<string>();
    const waiting: ChatPendingSubmission[] = [...queue.pending];
    for (const item of [...queue.transcript, ...queue.pending.filter((item) => item.failure)]) {
      if (item.failure) {
        present.push(...failedSubmissionMessages(item));
        continue;
      }
      const accepted = canonical.find(
        (message) => !claimedNow.has(message.id) && claimed.get(chatMessageIdentity(message)) === item.message.id,
      );
      if (accepted) {
        claimedNow.add(accepted.id);
        const index = canonical.indexOf(accepted);
        present[index] = { ...accepted, animationKey: item.message.id };
        claimed.delete(chatMessageIdentity(accepted));
        claimed.set(item.message.id, item.message.id);
        if (!item.accepted) waiting.push(item);
      } else {
        waiting.push(item);
        present.push(...pendingSubmissionMessages(item));
      }
    }
    previous = present;
    // Keep only aliases of retained canonical rows, including the upstream optimistic identity.
    // A genuinely different explicit animation key remains the provider's new identity.
    identities = new Map(
      messages.flatMap((message, index) => {
        const identity = {
          id: message.id,
          upstream: chatMessageIdentity(message),
          presentation: chatMessageIdentity(present[index]),
          source: message,
          displayed: present[index],
        };
        return [
          [identity.id, identity],
          [identity.upstream, identity],
        ];
      }),
    );
    const waitingById = new Map(waiting.map((item) => [item.message.id, item]));
    const ordered = pending.flatMap((item) => waitingById.get(item.message.id) ?? []);
    return {
      messages: present,
      historyMessages: history(present, [...issued.values()], receipts, claimed),
      queuedFollowUps: queue.items,
      pending: ordered.length ? ordered : undefined,
    };
  };
  const captureQueuedRemoval = (action: ChatRendererAction, pending: ChatPendingSubmission[] = []) => {
    const stopping = action.type === "stop";
    const removing = action.type === "queue" && action.operation === "remove";
    // A send first shown in the transcript can receive its queue acknowledgement during Stop.
    const captured = new Set(stopping ? pending.filter((item) => !item.failure).map((item) => item.message.id) : []);
    const release =
      stopping || removing
        ? queuePresentation.captureRemoval(removing ? action.item.id : undefined, captured)
        : () => false;
    return (current: ChatPendingSubmission[] = []) => {
      const released = release();
      const remaining = current.filter((item) => !captured.has(item.message.id) || !item.queue || item.failure);
      return released || remaining.length !== current.length ? remaining : undefined;
    };
  };
  return Object.assign(present, { captureQueuedRemoval });
};

export const visibleChatDraftAttachments = (
  attachments: ChatPendingSubmission["attachments"],
  pending?: ChatPendingSubmission | ChatPendingSubmission[],
) => {
  // Failed input is back in the composer, so its files show there again.
  const submitted = pending ? [pending].flat().filter((item) => !item.failure && !item.uncertainDelivery) : [];
  return attachments.filter(
    (attachment) => !submitted.some((item) => item.attachments.some((sent) => sent.id === attachment.id)),
  );
};
