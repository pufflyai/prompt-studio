import type { ChatDraft } from "@pstdio/sdk/extensions";
import { returnFailedChatInput } from "./chat-failed-submission";
import type { ChatPendingSubmission } from "./chat-pending-submission";

export const isUnresolvedChatSubmission = (item: ChatPendingSubmission) =>
  item.uncertainDelivery || Boolean(item.unresolved?.recovery.isRetained());

export const hasUnresolvedChatSubmission = (pending?: ChatPendingSubmission[]) =>
  pending?.some(isUnresolvedChatSubmission) ?? false;

export const discardPendingChatSubmission = (
  input: {
    read: () => { pending?: ChatPendingSubmission[] };
    publish: (update: { pending?: ChatPendingSubmission[] }) => void;
  },
  id: string,
) => {
  const { pending } = input.read();
  const attempt = pending?.find((item) => item.message.id === id && (item.unresolved || item.uncertainDelivery));
  if (attempt) input.publish({ pending: pending?.filter((item) => item !== attempt) });
};

type RetainedMessage = Pick<ChatDraft, "text" | "attachments">;

export type RestoreRetainedChatSubmission = (receive: (message: RetainedMessage) => boolean) => Promise<boolean>;

export const createChatDraftRestoration = (
  input: {
    active: () => boolean;
    hasRetainedSubmission?: () => boolean;
    subscribeSubmissions?: (listener: () => void) => () => void;
    restoreRetainedSubmission?: RestoreRetainedChatSubmission;
    read: () => { draft: ChatDraft; pending?: ChatPendingSubmission[] };
    publish: (update: { pending?: ChatPendingSubmission[] }) => void;
  },
  changeDraft: (draft: ChatDraft) => void,
) => ({
  hasUnresolvedSubmission: () =>
    Boolean(input.hasRetainedSubmission?.()) || hasUnresolvedChatSubmission(input.read().pending),
  subscribeSubmissions: input.subscribeSubmissions ?? (() => () => {}),
  async resumeSending() {
    if (!input.active()) return;
    const attempt = input.read().pending?.find(isUnresolvedChatSubmission);
    if (attempt) {
      // The failed send already returned the text. Leave any edits made since then in place.
      attempt.unresolved?.recovery.discard();
      discardPendingChatSubmission(input, attempt.message.id);
      return;
    }
    await input.restoreRetainedSubmission?.((message) => {
      if (!input.active()) return false;
      const { draft } = input.read();
      const restored = returnFailedChatInput(draft, message);
      if (restored !== draft) changeDraft(restored);
      return true;
    });
  },
  dismissSubmission(id: string) {
    if (!input.active()) return;
    const { pending } = input.read();
    const failed = pending?.find((item) => item.message.id === id && item.failure && !item.failureDismissed);
    if (!failed) return;
    // The receipt stays so a late delivery can still claim it.
    input.publish({
      pending: pending?.map((item) => (item === failed ? { ...item, failureDismissed: true } : item)),
    });
  },
});
