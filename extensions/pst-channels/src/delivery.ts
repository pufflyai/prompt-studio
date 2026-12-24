import type { GrantSubject } from "./authorization";
import type { ReplyFile } from "./contracts";
import { bounded, cleanupTimeoutMs } from "./gateway-timeout";
import { restoreClaim, unsentClaim } from "./unsent-claim";
export type SlackTarget = {
  teamId: string;
  channelId: string;
  generation: number;
  threadTs?: string;
  botUserId?: string;
};
export type DeliveryAuthorization = boolean | "pending";
export type DeliveryStatus = "queued" | "sending" | "delivered" | "failed" | "uncertain" | "abandoned";

export type Delivery = {
  id: string;
  revision: number;
  destination: string;
  target: SlackTarget;
  grantId: string;
  grantRevision?: string;
  sourceRevision?: string;
  /** Independent destinations can keep sending after their inbound source changes. */
  replySourceRevision?: string;
  alertSource?: string;
  mirrorPending?: boolean;
  post?: {
    channelName: string;
    source: string;
    inboundId?: string;
    agentId?: string;
    routineId?: string;
    routineRevision?: string;
    alias?: string;
    destinationRevision?: string;
    targetSourceRevision?: string;
    occurrenceId?: string;
  };
  grantSubject?: GrantSubject;
  workerId?: string;
  streamAction?: SlackStreamAction["kind"];
  expectedReceipt?: string;
  /** The stored text already has its Prompt Studio links rewritten, as a segment of a longer reply. */
  linksRewritten?: true;
  replyFiles?: true;
  status: DeliveryStatus;
  attempts: number;
  receipt: string | null;
  /** Verified Slack share timestamp for a threaded file receipt. */
  uploadTs?: string;
  error: string | null;
  retryAt: number | null;
  createdAt: number;
};

export interface DeliveryJournal {
  read(id: string): Promise<Delivery | undefined>;
  save(previous: Delivery, next: Delivery): Promise<boolean>;
}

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

export interface DeliveryTransport {
  audience?(target: SlackTarget): Promise<DeliveryAuthorization>;
  post(input: {
    files?: ReplyFile[];
    deliveryId?: string;
    sourceRevision?: string;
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
    eventId: string;
    authorize?: () => Promise<boolean>;
    fileId: string;
    maxBytes?: number;
  }): Promise<SlackFileResult>;
}

export function uploadTimestamp(value: object) {
  if ("uploadTs" in value && typeof value.uploadTs === "string" && slackMessageId.test(value.uploadTs))
    return { uploadTs: value.uploadTs };
  return {};
}

export const slackMessageId = /^\d{10,}\.\d{6}$/;
const validReceipt = (delivery: Delivery, id: string) =>
  delivery.target.teamId.startsWith("@") ? /^[^\p{C}]{1,160}$/u.test(id) && !!id.trim() : slackMessageId.test(id);
const validPostReceipt = (delivery: Delivery, id: string) =>
  validReceipt(delivery, id) || (delivery.replyFiles && delivery.target.threadTs && /^F[A-Z0-9]{2,40}$/.test(id));
function threadShare(delivery: Delivery, outcome: Extract<PostResult, { kind: "delivered" }>) {
  if (delivery.replyFiles && delivery.target.threadTs && outcome.messageId.startsWith("F"))
    return uploadTimestamp(outcome);
  return {};
}
const deliveryWindowMs = 15 * 60 * 1000;
const maxAttempts = 5;

const update = async (journal: DeliveryJournal, previous: Delivery, patch: Partial<Delivery>) => {
  const next = { ...previous, ...patch, revision: previous.revision + 1 };
  if (next.post && patch.status === "delivered") next.mirrorPending = true;
  return (await journal.save(previous, next)) ? next : undefined;
};

// Attempts this process is still making, by worker and delivery. A record this worker left
// sending without one here was interrupted, for example when saving its outcome failed.
const attempting = new Set<string>();
const attemptKey = (workerId: string | undefined, id: string) => JSON.stringify([workerId ?? null, id]);

/**
 * Whether a sending delivery has no attempt in progress: another worker run claimed it, or this
 * run's attempt has returned or thrown without saving its outcome.
 */
export const sendingInterrupted = (delivery: Delivery, workerId: string | undefined) =>
  delivery.status === "sending" &&
  (delivery.workerId !== workerId || !attempting.has(attemptKey(workerId, delivery.id)));

export const canDispatch = (delivery: Delivery, at: number) =>
  (delivery.status === "queued" || (delivery.status === "failed" && delivery.retryAt !== null)) &&
  (delivery.retryAt === null || at >= delivery.retryAt);

// Sleep may outlast the window before a Slack reply or routine can run.
// Reauthorize unsent work on wake, including explicit rate limits. Keep
// both the attempt cap and the maximum wait for any individual retry.
const resumable = (delivery: Delivery) =>
  !delivery.target.teamId.startsWith("@") &&
  (delivery.target.threadTs || delivery.post?.routineId || delivery.id.startsWith("alert-")) &&
  (delivery.attempts === 0 || delivery.error === "rate_limited" || delivery.error === "authorization_pending");

// Never turn a manual retry into work that can outlive the delivery window.
// A concurrent settlement wins the revision check in update().
export const deferAuthorization = async (journal: DeliveryJournal, delivery: Delivery) => {
  if (!resumable(delivery) || !canDispatch(delivery, Date.now())) return;
  return update(journal, delivery, {
    status: "failed",
    error: "authorization_pending",
    retryAt: Date.now() + 60_000,
  });
};

const expired = (delivery: Delivery, now: number) =>
  delivery.attempts >= maxAttempts || (!resumable(delivery) && now >= delivery.createdAt + deliveryWindowMs);

type DispatchInput = {
  id: string;
  journal: DeliveryJournal;
  transport: DeliveryTransport;
  authorize(delivery: Delivery): Promise<DeliveryAuthorization>;
  loadText(delivery: Delivery): Promise<string | { text: string; files: ReplyFile[] }>;
  workerId?: string;
  now?: () => number;
};

const attemptDelivery = async ({
  id,
  journal,
  transport,
  authorize,
  loadText,
  workerId,
  now = Date.now,
}: DispatchInput) => {
  const pending = await journal.read(id);
  if (!pending || !canDispatch(pending, now())) return pending;
  if (expired(pending, now())) {
    return update(journal, pending, { status: "failed", error: "retry_window_expired", retryAt: null });
  }
  const permission = await authorize(pending);
  if (permission === "pending") return pending;
  if (!permission) {
    return update(journal, pending, { status: "failed", error: "access_denied", retryAt: null });
  }

  // Read the immutable payload before claiming the external attempt. A failed read is safe to retry.
  const payload = await loadText(pending);
  const sending = await update(journal, pending, {
    status: "sending",
    ...(workerId ? { workerId } : {}),
    attempts: pending.attempts + 1,
    error: null,
    retryAt: null,
  });
  if (!sending) return;
  // An authorization lookup failure happens before the first network call.
  const restore = () =>
    update(journal, sending, {
      status: pending.status,
      attempts: pending.attempts,
      error: pending.error,
      retryAt: pending.retryAt,
    });
  const deny = () => update(journal, sending, { status: "failed", error: "access_denied" });
  const confirmed = await authorize(sending).catch(() => "pending" as const);
  if (confirmed === "pending") return restore();
  if (!confirmed) return deny();

  let outcome: PostResult;
  try {
    const authorizeWrite = () => authorize(sending);
    outcome = await transport.post({
      target: sending.target,
      ...(typeof payload === "string" ? { text: payload } : payload),
      independent: !sending.target.threadTs && !sending.sourceRevision,
      authorize: authorizeWrite,
      deliveryId: id,
      sourceRevision: sending.sourceRevision,
    });
  } catch {
    // A transport exception may occur after Slack accepted the post. Never retry it automatically.
    outcome = { kind: "uncertain" };
  }
  switch (outcome.kind) {
    case "delivered":
      if (validPostReceipt(sending, outcome.messageId)) {
        return update(journal, sending, {
          status: "delivered",
          receipt: outcome.messageId,
          ...threadShare(sending, outcome),
        });
      }
      break;
    case "rateLimited": {
      const backoffMs = 1000 * 2 ** (sending.attempts - 1);
      const at = now();
      const retryAt = at + Math.max(backoffMs, outcome.retryAfterMs);
      const start = resumable(pending) ? at : sending.createdAt;
      const canRetry = sending.attempts < maxAttempts && retryAt < start + deliveryWindowMs;
      return update(journal, sending, { status: "failed", error: "rate_limited", retryAt: canRetry ? retryAt : null });
    }
    case "rejected":
      return update(journal, sending, { status: "failed", error: "platform_rejected" });
    case "authorizationPending":
      return restore();
    case "accessDenied":
      return deny();
  }
  return update(journal, sending, { status: "uncertain", error: "delivery_uncertain" });
};

export const dispatchDelivery = async (input: DispatchInput) => {
  const { id, journal, workerId } = input;
  const key = attemptKey(workerId, id);
  const current = await journal.read(id);
  // Only the attempt in progress may post or settle the delivery.
  if (attempting.has(key)) return current;
  // This worker's own attempt ended without saving its outcome. Slack may show it, so it becomes
  // uncertain and is never posted again.
  if (workerId && current?.status === "sending" && current.workerId === workerId) {
    return recoverDelivery(journal, id, current);
  }
  attempting.add(key);
  try {
    return await attemptDelivery(input);
  } finally {
    attempting.delete(key);
  }
};

// Call this only after confirming no attempt is in progress, for example with sendingInterrupted.
export const recoverDelivery = async (journal: DeliveryJournal, id: string, observed?: Delivery) => {
  const sending = observed ?? (await journal.read(id));
  if (sending?.status === "sending" && sending.id === id) {
    const previous = unsentClaim(sending);
    // Keep unsent evidence for a later sweep if this write stalls or is refused.
    if (previous && sending.workerId) {
      return bounded(restoreClaim(journal, sending.workerId, previous), cleanupTimeoutMs).catch(() => undefined);
    }
    return update(journal, sending, { status: "uncertain", error: "delivery_uncertain" });
  }
  return sending;
};

export const resolveDelivery = async (
  journal: DeliveryJournal,
  id: string,
  expectedRevision: number,
  decision: { kind: "abandon" } | { kind: "confirm"; messageId: string },
) => {
  const current = await journal.read(id);
  if (current?.status !== "uncertain" || current.revision !== expectedRevision) {
    throw new Error("The delivery changed. Reload it before resolving the outcome.");
  }
  if (decision.kind === "confirm" && !validReceipt(current, decision.messageId)) {
    throw new Error("Enter the Slack message timestamp from the confirmed post.");
  }
  if (decision.kind === "confirm" && current.expectedReceipt) {
    throw new Error("A Slack message timestamp only confirms the start of a stream. Abandon this uncertain step.");
  }
  const next = await update(
    journal,
    current,
    decision.kind === "abandon"
      ? { status: "abandoned", error: null }
      : { status: "delivered", receipt: decision.messageId, error: null },
  );
  if (!next) throw new Error("The delivery changed. Reload it before resolving the outcome.");
  return next;
};

export const requeueDelivery = async (journal: DeliveryJournal, current: Delivery) => {
  if (
    current.status !== "failed" ||
    current.error !== "platform_rejected" ||
    current.attempts >= maxAttempts ||
    Date.now() >= current.createdAt + deliveryWindowMs
  ) {
    throw new Error("This Slack delivery is not eligible for retry. Check its current outcome.");
  }
  const next = await update(journal, current, { status: "queued", error: null, retryAt: null });
  if (!next) throw new Error("The delivery changed. Reload it before retrying.");
  return next;
};
