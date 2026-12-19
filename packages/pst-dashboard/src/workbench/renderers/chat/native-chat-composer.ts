import type { ChatRendererSnapshot, ResourceRef } from "@pstdio/sdk/extensions";
import type { NativeChatHostServices } from "./native-chat-host";

interface NativeChatComposerAvailability {
  conversation: ChatRendererSnapshot;
  account?: NativeChatHostServices["account"];
  sending: boolean;
  resource?: ResourceRef;
  uploading: boolean;
  editingQueue: boolean;
  unresolved: boolean;
}

export const nativeChatComposerAvailability = (props: NativeChatComposerAvailability) => {
  const { conversation, account, sending, resource, uploading, editingQueue, unresolved } = props;
  const composerRequestsDisabled = Boolean(conversation.readOnly || account?.progress);
  // Starting a session replaces the draft resource with a different conversation owner.
  const keepDraftEditableWhileSubmitting = resource?.type === "session";
  const sendBlocksEditing = sending && !keepDraftEditableWhileSubmitting;
  const inputDisabled = uploading || sendBlocksEditing;
  return {
    inputDisabled,
    keepDraftEditableWhileDisabled: uploading && !sendBlocksEditing,
    keepDraftEditableWhileSubmitting,
    composerRequestsDisabled,
    showAgentQuestionAlongsideDraft: Boolean(
      account?.progress && !conversation.readOnly && !editingQueue && !conversation.approval,
    ),
    agentQuestionSubmitDisabled: Boolean(sending || account?.blocked || account?.progress),
    submitDisabled:
      composerRequestsDisabled ||
      unresolved ||
      conversation.submitDisabled ||
      (editingQueue && conversation.queueReadOnly) ||
      sending ||
      inputDisabled,
  };
};
