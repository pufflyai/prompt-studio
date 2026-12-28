import { Box, Button, Text } from "@chakra-ui/react";
import { PaletteShortcut, resolveShortcutDisplayPart } from "@/components/command-palette/palette-shortcut";
import { createSerializedPromptState } from "../utils/editor-state";
import { ChatInputEditor } from "./chat-input";
import type { ChatPanelComposerProps } from "./chat-panel-composer";

const queueHint = (canSteer: boolean) => ({
  placeholder: (
    <>
      <PaletteShortcut binding={canSteer ? "Mod+Enter" : "Enter"} /> to queue
    </>
  ),
  description: canSteer ? `${resolveShortcutDisplayPart("Mod").label}+Enter to queue` : "Enter to queue",
});

interface QueuedComposerInputProps extends ChatPanelComposerProps {
  editing: boolean;
  hasQueuedFollowUps: boolean;
}
export const QueuedComposerInput = (props: QueuedComposerInputProps) => {
  const {
    conversationKey,
    recentUserMessages,
    actions,
    attachmentActions,
    attachedResources,
    attachmentList,
    chatInputAutoFocus,
    chatInputPlaceholder,
    chatInputQuestionPrompt,
    keepDraftVisibleForQuestion,
    questionSubmitDisabled,
    composerDecision,
    chatInputCommands,
    inputDisabled,
    keepDraftEditableWhileDisabled,
    keepDraftEditableWhileSubmitting,
    submitDisabled,
    readOnlyQueue,
    onAttachFiles,
    onAttachText,
    onClearAttachments,
    onInterrupt,
    queuedComposer,
    streaming,
  } = props;
  const { editing, hasQueuedFollowUps } = props;
  const actionLabel = queuedComposer.createNew ? "Create new queue item" : "Update";
  const running = streaming && !editing;
  const canQueue = running && !readOnlyQueue && !submitDisabled && !inputDisabled;
  const hint = canQueue ? queueHint(Boolean(props.onSubmitNow)) : undefined;
  return (
    <Box
      onKeyDown={(event) => {
        if (
          event.key !== "Escape" ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing ||
          !editing ||
          inputDisabled ||
          queuedComposer.updating ||
          !event.currentTarget.contains(event.target as Node)
        )
          return;
        event.preventDefault();
        event.stopPropagation();
        queuedComposer.discard();
      }}
    >
      <ChatInputEditor
        key={`${conversationKey ?? ""}:${queuedComposer.editorKey}`}
        replaceDraft={queuedComposer.replaceDraft}
        quoteRef={props.quoteRef}
        recentUserMessages={recentUserMessages}
        placeholder={hint?.placeholder ?? chatInputPlaceholder}
        ariaDescription={hint?.description}
        suggestedReply={editing ? undefined : props.suggestedReply}
        defaultState={queuedComposer.editorState ?? createSerializedPromptState(queuedComposer.inputValue)}
        streaming={running}
        onSubmit={queuedComposer.submit}
        onSubmitNow={editing ? undefined : props.onSubmitNow}
        onInterrupt={editing ? undefined : onInterrupt}
        onAttachFiles={onAttachFiles}
        onAttachText={onAttachText}
        onChange={queuedComposer.change}
        onEditorStateChange={queuedComposer.changeState}
        initialSelection={queuedComposer.initialSelection}
        onSelectionChange={queuedComposer.changeSelection}
        actions={actions}
        submitActions={
          editing ? (
            <Button
              size="xs"
              variant="ghost"
              onClick={queuedComposer.discard}
              disabled={queuedComposer.updating || inputDisabled}
            >
              Cancel
            </Button>
          ) : null
        }
        attachmentActions={attachmentActions}
        attachedResources={attachedResources}
        onClearAttachments={onClearAttachments}
        attachmentList={attachmentList}
        isDisabled={inputDisabled || queuedComposer.updating}
        keepDraftEditableWhileDisabled={keepDraftEditableWhileDisabled && !queuedComposer.updating}
        // A degraded queue cannot accept another queued draft; keep text and Stop available.
        // Question/decision takeovers have their own response controls and remain enabled.
        submitDisabled={submitDisabled || (streaming && readOnlyQueue) || (editing && queuedComposer.stale)}
        attachedToTop={!editing && hasQueuedFollowUps}
        questionPrompt={chatInputQuestionPrompt}
        keepDraftVisibleForQuestion={keepDraftVisibleForQuestion}
        questionSubmitDisabled={questionSubmitDisabled}
        decision={composerDecision}
        autoFocus={chatInputAutoFocus}
        focusSignal={queuedComposer.focusSignal}
        submitTitle={editing ? actionLabel : undefined}
        submitLabel={editing ? actionLabel : undefined}
        retainTextUntilAcknowledged={editing}
        keepDraftEditableWhileSubmitting={keepDraftEditableWhileSubmitting}
        commands={chatInputCommands}
      />
      <QueuedComposerNotice queuedComposer={queuedComposer} editing={editing} />
    </Box>
  );
};

const QueuedComposerNotice = (props: Pick<QueuedComposerInputProps, "queuedComposer" | "editing">) => {
  const { queuedComposer, editing } = props;
  const stale = editing && queuedComposer.stale;
  const notice =
    queuedComposer.error ??
    (stale ? "This request changed. Select it again in the queue to continue with your edit." : queuedComposer.notice);
  if (!notice) return null;
  const failure = Boolean(queuedComposer.error || stale);
  return (
    <Text
      mt="2xs"
      color={failure ? "fg.error" : "fg.muted"}
      textStyle="label/S/regular"
      role={failure ? "alert" : "status"}
      aria-label="Queued edit notice"
    >
      {notice}
      {stale && (
        <Button size="xs" variant="ghost" onClick={queuedComposer.selectDraft}>
          Return to queue
        </Button>
      )}
    </Text>
  );
};
