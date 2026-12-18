import type { ChatQueuedRequest } from "@pstdio/sdk/extensions";
import type { SessionMessage } from "@pstdio/ui/chat-ui";
import type { ChatPendingSubmission } from "./chat-pending-submission";
import { chatMessageIdentity, hasDeliveredChatMessage } from "./chat-submission-identity";

const sameRequest = (item: ChatPendingSubmission, request: ChatQueuedRequest) =>
  !item.knownQueued.has(request.id) &&
  request.prompt === item.text &&
  (request.attachments?.length ?? 0) === item.attachments.length &&
  item.attachments.every((file) => request.attachments?.some((saved) => saved.id === file.id));
const matchesQueuedRequest = (item: ChatPendingSubmission, request: ChatQueuedRequest) =>
  !request.steeringDelivery && sameRequest(item, request);

/**
 * The server saves a direct send under its delivery ID before the agent reads it, while the
 * request waits for that read. The saved delivery identifies the send early.
 */
export const identifyHeldDirectSends = (pending: ChatPendingSubmission[] = [], saved: ChatQueuedRequest[] = []) => {
  const used = new Set(pending.flatMap((item) => (item.deliveryId ? [item.deliveryId] : [])));
  let changed = false;
  const next = pending.map((item) => {
    if (!item.direct || item.deliveryId || item.failure) return item;
    const held = saved.find(
      (request) => request.steeringDelivery && !used.has(request.steeringDelivery.id) && sameRequest(item, request),
    );
    if (!held?.steeringDelivery) return item;
    used.add(held.steeringDelivery.id);
    changed = true;
    item.onHeld?.();
    return { ...item, deliveryId: held.steeringDelivery.id };
  });
  return changed ? next : pending;
};

// The agent reads live input at its next step, such as after a running tool. Until it echoes the
// message, the person still sees what they sent in the conversation rather than in the queue.
const heldDeliveryMessage = (request: ChatQueuedRequest, deliveryId: string): SessionMessage => ({
  id: deliveryId,
  role: "user",
  delivery: "pending",
  parts: [
    { type: "text", text: request.prompt },
    ...(request.attachments ?? []).map((attachment) => ({
      type: "file" as const,
      fileId: attachment.id,
      filename: attachment.name,
      mediaType: attachment.mediaType,
      size: attachment.size,
      url: attachment.url ?? "",
    })),
  ],
});

const canClaim = (claims: Map<string, string>, id: string, owner: string) =>
  !claims.has(id) || claims.get(id) === owner;
const findQueuedReceipt = (
  saved: ChatQueuedRequest[],
  claims: Map<string, string>,
  item: ChatPendingSubmission,
  echo: boolean,
) => {
  if (item.direct || (!item.queue && echo)) return undefined;
  return saved.find((request) => canClaim(claims, request.id, item.message.id) && matchesQueuedRequest(item, request));
};
const claimQueuedReceipt = (
  claims: Map<string, string>,
  receipts: Map<string, ChatPendingSubmission>,
  item: ChatPendingSubmission,
  request: ChatQueuedRequest,
  echoed: boolean,
) => {
  claims.set(request.id, item.message.id);
  if (!echoed) receipts.set(request.id, { ...item, echoed: true });
};

const presentSavedRequests = (
  saved: ChatQueuedRequest[],
  pending: ChatPendingSubmission[],
  messages: SessionMessage[],
  live: boolean,
) => {
  const items: ChatQueuedRequest[] = [];
  const held: SessionMessage[] = [];
  for (const request of saved) {
    const delivery = request.steeringDelivery;
    if (!delivery) {
      items.push(request);
      continue;
    }
    if (hasDeliveredChatMessage(messages, delivery.id, request.attachments)) continue;
    const send = pending.find((item) => item.direct && item.deliveryId === delivery.id);
    // The send that owns this delivery shows its own message, unless it failed or is unconfirmed.
    if (send && !send.uncertainDelivery && !send.failure) continue;
    // Unconfirmed input stays visible in the queue once its run ends or is replaced.
    const current = !request.activeRunStartedAt || request.activeRunStartedAt === delivery.runStartedAt;
    if (!send && live && current) held.push(heldDeliveryMessage(request, delivery.id));
    else items.push(request);
  }
  return { items, held };
};

/** Queue receipts can disappear before their canonical history arrives. */
export const createPendingChatQueuePresentation = (messageClaims: Map<string, string>) => {
  const claims = new Map<string, string>();
  const receipts = new Map<string, ChatPendingSubmission>();
  let capacity = 0;
  const transfer = (saved: ChatQueuedRequest[], pending: ChatPendingSubmission[], messages: SessionMessage[]) => {
    capacity = Math.max(capacity, saved.length + pending.length + messages.length);
    for (const id of claims.keys()) if (!saved.some((item) => item.id === id)) claims.delete(id);
    // Bound abandoned receipts by the largest retained view, rather than cumulative sends.
    for (const id of receipts.keys()) {
      if (receipts.size <= capacity) break;
      if (!saved.some((item) => item.id === id)) receipts.delete(id);
    }
    return [...receipts.values()];
  };
  const reconcile = (item: ChatPendingSubmission, saved: ChatQueuedRequest[], echo: boolean) => {
    if (item.echoed) return { pending: item.accepted ? undefined : item };
    // The server may queue an input while the client still shows an idle session.
    const receipt = findQueuedReceipt(saved, claims, item, echo);
    if (!item.queue && !receipt) return { transcript: item };
    if (receipt) claimQueuedReceipt(claims, receipts, { ...item, queue: true }, receipt, echo);
    if (receipt || echo) {
      // Only a matching receipt can confirm a rejected submission.
      item.onQueueReceipt?.();
      return { pending: !item.accepted && !item.failure ? { ...item, queue: true, echoed: true } : undefined };
    }
    return {
      pending: item,
      row: item.failure
        ? undefined
        : { id: item.message.id, prompt: item.text, attachments: item.attachments, sending: true },
    };
  };
  const present = (
    saved: ChatQueuedRequest[],
    pending: ChatPendingSubmission[],
    messages: SessionMessage[],
    live = false,
  ) => {
    const echoed = new Set(messages.map((message) => messageClaims.get(chatMessageIdentity(message))));
    for (const [id, item] of receipts) if (echoed.has(item.message.id)) receipts.delete(id);
    const { items, held } = presentSavedRequests(saved, pending, messages, live);
    const waiting: ChatPendingSubmission[] = [];
    const transcript: ChatPendingSubmission[] = [];
    // Give sends already presented in the queue first claim on matching queue rows.
    for (const item of [...pending.filter((item) => item.queue), ...pending.filter((item) => !item.queue)]) {
      const next = item.unresolved ? { pending: item } : reconcile(item, saved, echoed.has(item.message.id));
      if (next.transcript) transcript.push(next.transcript);
      if (next.pending) waiting.push(next.pending);
      if (next.row) items.push(next.row);
    }
    return { items, held, pending: waiting, transcript };
  };
  const captureRemoval = (id: string | undefined, submissions: Set<string>) => {
    const removed = id ? [id] : [...receipts.keys()];
    return () => {
      let changed = false;
      for (const [key, item] of receipts) {
        if (removed.includes(key) || submissions.has(item.message.id)) changed = receipts.delete(key) || changed;
      }
      return changed;
    };
  };
  return { transfer, present, captureRemoval };
};
