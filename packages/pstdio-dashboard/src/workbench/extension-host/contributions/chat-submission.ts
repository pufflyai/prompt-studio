import type { ChatDraft, ChatRendererAction, ChatRendererSnapshot } from "@pstdio/sdk/extensions";
import { UnresolvedSubmissionError } from "@pstdio/ui";
import type { QueuedSteeringResult } from "pstdio-api-contracts";
import { discardPendingChatSubmission, isUnresolvedChatSubmission } from "./chat-draft-restoration";
import { returnFailedChatInput } from "./chat-failed-submission";
import { type ChatPendingSubmission, createChatPendingSubmission } from "./chat-pending-submission";
import { chatMessageIdentity, hasDeliveredChatMessage } from "./chat-submission-identity";

export interface SubmittedDraft {
  draftText: string;
  draftEdits: number;
  onQueueReceipt?(): void;
  restorePicks?(current: string, returned: string): () => void;
}

type Submit = Extract<ChatRendererAction, { type: "submit" }>;
type DirectDelivery = Exclude<QueuedSteeringResult, { status: "rejected" }>;
export type DirectChatSubmission = () => Promise<QueuedSteeringResult>;
type Handler = (action: ChatRendererAction) => Promise<unknown>;
export type TrackChatSubmission = <T>(action: Submit, execute: () => Promise<T>, discard: () => void) => Promise<T>;

const deliverDirectly = async (send: DirectChatSubmission, record: (result: DirectDelivery) => void) => {
  const result = await send();
  if (result.status === "rejected") throw new Error(result.message);
  // The server has saved both accepted and uncertain deliveries under this exact ID.
  record(result);
  return {};
};

const acceptPendingDelivery = (
  current: ChatPendingSubmission[] | undefined,
  id: string | undefined,
  terminal: boolean | undefined,
  deliveryId: string | undefined,
) =>
  current?.flatMap((item) => {
    if (item.message.id !== id) return [item];
    return terminal ? [] : [{ ...item, accepted: true, deliveryId }];
  });

const unresolvedDraftSubmission = (action: Submit, pending?: ChatPendingSubmission[]) =>
  action.questionResponse ? undefined : pending?.find(isUnresolvedChatSubmission);

const withoutSentAttachments = (draft: ChatDraft, sentAttachments: ChatDraft["attachments"]) => {
  const sent = new Set(sentAttachments.map((attachment) => attachment.id));
  return draft.attachments.filter((attachment) => !sent.has(attachment.id));
};

const transferSentAttachments = (
  draft: ChatDraft,
  pending: ChatPendingSubmission | undefined,
  changeDraft: (draft: Partial<ChatDraft>) => void,
) => {
  if (!pending?.attachments.length) return;
  const attachments = withoutSentAttachments(draft, pending.attachments);
  if (attachments.length !== draft.attachments.length) changeDraft({ attachments });
};

const hasNewerText = (draft: ChatDraft, sent?: string) =>
  sent !== undefined && draft.text.length > 0 && draft.text.trim() !== sent.trim();

const ownedRevision = (before: number, after: number, submitted = before) => (submitted === before ? after : undefined);

/** The resource owner keeps a single in-flight handoff even while its presentation is closed. */
export const createChatSubmissionRunner = (input: {
  read(): {
    draft: ChatDraft;
    conversation: ChatRendererSnapshot;
    edits: number;
    active?: boolean;
    pending?: ChatPendingSubmission[];
  };
  execute(action: ChatRendererAction, handler: Handler): Promise<{ snapshot?: ChatRendererSnapshot }>;
  publish(update: { sending?: boolean; pending?: ChatPendingSubmission[]; error?: string }): void;
  changeDraft(draft: Partial<ChatDraft>): void;
  fail(error: unknown): void;
  trackSubmission?: TrackChatSubmission;
}) => {
  let submission: Promise<undefined> | undefined;
  let sequence = 0;
  return (
    action: Submit,
    handler: Handler,
    invocation?: Pick<typeof input, "execute" | "changeDraft"> &
      Partial<SubmittedDraft> & {
        directSend?: DirectChatSubmission;
      },
  ) => {
    if (submission) return submission;
    const source = { ...input, ...invocation };
    const before = source.read();
    const directSend = source.directSend;
    const retained = unresolvedDraftSubmission(action, before.pending);
    if (retained)
      return Promise.reject(retained.unresolved ?? new Error("Check your last message before sending again."));
    sequence = Math.max(sequence, ...(before.pending ?? []).map((item) => item.sequence));
    const pending = !action.questionResponse
      ? createChatPendingSubmission(
          action,
          before.conversation.messages ?? [],
          before.conversation.queuedFollowUps ?? [],
          Boolean(before.conversation.streaming) && !directSend,
          ++sequence,
          Boolean(directSend),
        )
      : undefined;
    // Sending a returned message again replaces its failed copy.
    const kept = pending
      ? before.pending?.filter(
          (item) =>
            !item.failure ||
            Boolean(item.unresolved) ||
            item.text !== action.text ||
            item.attachments.some((file) => !action.attachments.some((sent) => sent.id === file.id)),
        )
      : before.pending;
    source.publish({ sending: true, pending: [...(kept ?? []), ...(pending ? [pending] : [])] });
    transferSentAttachments(source.read().draft, pending, source.changeDraft);
    // Attachment transfer is ours. Any edits during lookup belong to a newer draft.
    const submittedEdits = ownedRevision(before.edits, source.read().edits, invocation?.draftEdits);
    const keepNewerText = hasNewerText(before.draft, invocation?.draftText);
    const failed = { text: invocation?.draftText ?? action.text, attachments: action.attachments };
    // Failed input goes back in the composer, ahead of any newer typing. Returns what the
    // composer held before, so a late delivery can put it back.
    const returnInput = () => {
      if (action.questionResponse) return undefined;
      const draft = source.read().draft;
      const returned = returnFailedChatInput(draft, failed);
      const submittedTextStillPresent =
        source.read().edits === submittedEdits && draft.text.trim() === failed.text.trim();
      const restorePreviousPicks =
        returned.text !== draft.text ? invocation?.restorePicks?.(draft.text, returned.text) : undefined;
      if (returned !== draft) source.changeDraft(returned);
      // A late echo owns the submitted text and files, while newer typing belongs in the composer.
      const attachments = withoutSentAttachments(draft, failed.attachments);
      return {
        draftEdits: source.read().edits,
        restore(changeDraft: typeof source.changeDraft) {
          restorePreviousPicks?.();
          changeDraft({ text: submittedTextStillPresent ? "" : draft.text, attachments });
        },
      };
    };
    let delivery: DirectDelivery | undefined;
    const record = (result: DirectDelivery) => {
      delivery = result;
    };
    const execute = () => source.execute(action, directSend ? () => deliverDirectly(directSend, record) : handler);
    const discard = () => {
      if (pending && source.read().active !== false) discardPendingChatSubmission(source, pending.message.id);
    };
    submission = (
      source.trackSubmission && !action.questionResponse ? source.trackSubmission(action, execute, discard) : execute()
    )
      .then((result) => {
        const current = source.read();
        // Submitted-input tags are an explicit alternative to a canonical user echo
        // (for example an acknowledged native operation that produces no chat message).
        const terminal =
          result.snapshot &&
          ("sentTag" in result.snapshot ||
            (!pending?.queue && result.snapshot.messages !== undefined && result.snapshot.streaming === false));
        const acknowledged = acceptPendingDelivery(
          current.pending,
          pending?.message.id,
          terminal,
          delivery?.deliveryId,
        );
        const held =
          delivery?.status === "uncertain"
            ? acknowledged?.find((item) => item.message.id === pending?.message.id)
            : undefined;
        if (
          held?.deliveryId &&
          !hasDeliveredChatMessage(current.conversation.messages ?? [], held.deliveryId, held.attachments)
        ) {
          const returned = returnInput();
          source.publish({
            sending: false,
            pending: acknowledged?.map((item) =>
              item === held ? { ...item, uncertainDelivery: true, returned } : item,
            ),
          });
          return undefined;
        }
        source.publish({ sending: false, pending: acknowledged });
        if (!action.questionResponse && !keepNewerText && source.read().edits === submittedEdits)
          source.changeDraft({ text: "" });
        return undefined;
      })
      .catch((error) => {
        const current = source.read();
        if (error instanceof UnresolvedSubmissionError && pending) {
          // Sending stays blocked until delivery is known.
          returnInput();
          source.publish({
            sending: false,
            pending: current.pending?.map((item) =>
              item.message.id === pending.message.id ? { ...item, failure: error.message, unresolved: error } : item,
            ),
          });
          throw error;
        }
        const queued = current.pending?.find((item) => item.message.id === pending?.message.id && item.queue);
        if (queued && !queued.echoed) {
          // Existing transcript messages cannot confirm a rejected write. A subsequent queue receipt can.
          const knownMessages = new Set(queued.knownMessages);
          for (const message of current.conversation.messages ?? []) {
            knownMessages.add(message.id);
            knownMessages.add(chatMessageIdentity(message));
          }
          const returned = returnInput();
          source.publish({
            sending: false,
            pending: current.pending?.map((item) =>
              item === queued
                ? {
                    ...item,
                    knownMessages,
                    onQueueReceipt: invocation?.onQueueReceipt,
                    failure: error instanceof Error ? error.message : String(error),
                    returned,
                  }
                : item,
            ),
          });
          throw error;
        }
        if (queued?.echoed) invocation?.onQueueReceipt?.();
        else returnInput();
        source.publish({
          sending: false,
          pending: source.read().pending?.filter((item) => item.message.id !== pending?.message.id),
        });
        source.fail(error);
        throw error;
      })
      .finally(() => {
        submission = undefined;
        source.publish({ sending: false });
      });
    return submission;
  };
};
