import { Box, Flex, Stack, useSlotRecipe } from "@chakra-ui/react";
import type { ReactNode, Ref } from "react";
import { chatComposerRecipe } from "@/theme/recipes/chat-composer";
import { queuedFollowUpRecipe } from "@/theme/recipes/queued-follow-up";
import type { useQueuedFollowUpComposer } from "./use-queued-follow-up-composer";

export { useQueuedFollowUpComposer } from "./use-queued-follow-up-composer";

import type { PromptCommand } from "@/components/rich-text";
import type { ChatInputQuestionPrompt } from "./chat-input-question-prompt";
import type { ComposerDecision } from "./composer-decision";
import type { QueuedFollowUp } from "./message-types";
import { QueuedComposerInput } from "./queued-composer-input";
import { QueuedFollowUpList } from "./queued-follow-up-list";
import type { QueuedFollowUpMoveDirection } from "./queued-follow-up-list-state";

export interface ChatPanelComposerProps {
  conversationKey?: string;
  recentUserMessages: string[];
  actions?: ReactNode;
  /** Attachment controls shown only while editing a message draft. */
  attachmentActions?: ReactNode;
  composerHeader?: ReactNode;
  composerFallback?: ReactNode;
  /** Show the queue read-only above `composerFallback`. Without it the fallback hides the queue. */
  readOnlyQueue?: boolean;
  attachedResources?: string[];
  attachmentList?: ReactNode;
  chatInputAutoFocus: boolean;
  chatInputPlaceholder: string;
  chatInputQuestionPrompt?: ChatInputQuestionPrompt;
  keepDraftVisibleForQuestion?: boolean;
  questionSubmitDisabled?: boolean;
  composerDecision?: ComposerDecision;
  chatInputCommands: PromptCommand[];
  hasWorkspaceHub: boolean;
  inputDisabled: boolean;
  keepDraftEditableWhileDisabled?: boolean;
  keepDraftEditableWhileSubmitting?: boolean;
  submitDisabled: boolean;
  onAttachFiles?: (files: File[]) => void;
  onAttachText?: (text: string) => void;
  onClearAttachments?: () => void;
  onInterrupt?: () => void;
  onSubmitNow?: (text: string, attachments: string[]) => void | Promise<void>;
  onQueuedFollowUpMove?: (
    itemId: string,
    direction: QueuedFollowUpMoveDirection,
    steps?: number,
    selection?: {
      source: QueuedFollowUp;
      items: QueuedFollowUp[];
      target?: QueuedFollowUp;
      placement?: "before" | "after";
    },
  ) => void;
  onQueuedFollowUpRemove?: (itemId: string, item?: QueuedFollowUp) => void;
  onQueuedFollowUpUpdate?: (itemId: string, prompt: string) => void | Promise<void>;
  onQueuedFollowUpSteer?: (item: QueuedFollowUp) => void | Promise<void>;
  onQueuedFollowUpCombine?: (source: QueuedFollowUp, target: QueuedFollowUp) => void | Promise<void>;
  queueSteeringUnavailableReason?: string | null;
  unsavedQueueItemIds?: string[];
  queuedComposer: ReturnType<typeof useQueuedFollowUpComposer>;
  queuedFollowUps: QueuedFollowUp[];
  streaming: boolean;
  workspaceHub?: ReactNode;
  workspaceActivityRef?: Ref<HTMLDivElement>;
}

export const ChatPanelComposer = (props: ChatPanelComposerProps) => {
  const {
    composerHeader,
    composerFallback,
    readOnlyQueue = false,
    chatInputQuestionPrompt,
    keepDraftVisibleForQuestion,
    composerDecision,
    hasWorkspaceHub,
    onQueuedFollowUpMove,
    onQueuedFollowUpRemove,
    onQueuedFollowUpUpdate,
    onQueuedFollowUpSteer,
    onQueuedFollowUpCombine,
    queueSteeringUnavailableReason,
    unsavedQueueItemIds = [],
    queuedComposer,
    queuedFollowUps,
    workspaceHub,
    workspaceActivityRef,
  } = props;
  const styles = useSlotRecipe({ recipe: queuedFollowUpRecipe })();
  const composerStyles = useSlotRecipe({ recipe: chatComposerRecipe })({ workspace: hasWorkspaceHub });
  const hasQueuedFollowUps = queuedFollowUps.length > 0;

  const hasPendingResponse = Boolean(chatInputQuestionPrompt || composerDecision);
  const editing = queuedComposer.isEditing && !hasPendingResponse;
  const editor = <QueuedComposerInput {...props} editing={editing} hasQueuedFollowUps={hasQueuedFollowUps} />;
  return (
    <Stack css={composerStyles.root} data-workbench-composer="">
      <Box className="ps-chat-composer__workspace" css={composerStyles.workspace}>
        <Flex align="center" minW="0">
          {workspaceHub && (
            <Box flex="1" minW="0">
              {workspaceHub}
            </Box>
          )}
          <Box ms="auto" ref={workspaceActivityRef} />
        </Flex>
        {composerHeader}
        {composerFallback && readOnlyQueue && (
          <QueuedFollowUpList
            items={queuedFollowUps}
            steeringUnavailableReason={queueSteeringUnavailableReason}
            readOnly
          />
        )}
        {composerFallback}
        {!composerFallback && (
          <>
            <QueuedFollowUpList
              items={queuedFollowUps}
              readOnly={readOnlyQueue}
              editor={editing ? editor : undefined}
              retainedEditor={editing && queuedComposer.createNew ? editor : undefined}
              retainedEditorPosition={queuedComposer.editingItem?.position}
              dirtyItemIds={[...queuedComposer.dirtyItemIds, ...unsavedQueueItemIds]}
              steeringUnavailableReason={queueSteeringUnavailableReason}
              onSteer={onQueuedFollowUpSteer}
              onCombine={onQueuedFollowUpCombine}
              editingItemId={queuedComposer.editingItemId}
              onEdit={onQueuedFollowUpUpdate && !keepDraftVisibleForQuestion ? queuedComposer.edit : undefined}
              onRemove={onQueuedFollowUpRemove}
              onMove={onQueuedFollowUpMove}
            />
            {editing && (
              <Box css={styles.draft} asChild>
                <button type="button" onClick={queuedComposer.selectDraft} aria-label="Edit saved draft">
                  {queuedComposer.draftValue || "Saved draft · select to edit"}
                </button>
              </Box>
            )}
          </>
        )}
        {!editing && (!composerFallback || hasPendingResponse) && editor}
      </Box>
    </Stack>
  );
};
