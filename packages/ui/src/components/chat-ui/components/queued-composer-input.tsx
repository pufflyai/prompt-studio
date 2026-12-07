import { Button } from "@ui-sdk/react/button";
import { createSerializedPromptState } from "../utils/editor-state";
import { ChatInput } from "./chat-input";
import type { ChatPanelComposerProps } from "./chat-panel-composer";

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
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Escape cancels editing when a child control has focus.
    <div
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
      <ChatInput
        key={`${conversationKey ?? ""}:${queuedComposer.editingItemId ?? "draft"}`}
        recentUserMessages={recentUserMessages}
        placeholder={chatInputPlaceholder}
        defaultState={queuedComposer.editorState ?? createSerializedPromptState(queuedComposer.inputValue)}
        streaming={editing ? false : streaming}
        onSubmit={queuedComposer.submit}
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
              data-size="xs"
              data-variant="ghost"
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
    </div>
  );
};

const QueuedComposerNotice = (props: Pick<QueuedComposerInputProps, "queuedComposer" | "editing">) => {
  const { queuedComposer, editing } = props;
  const stale = editing && queuedComposer.stale;
  const notice =
    queuedComposer.error ??
    (stale
      ? "This request changed. Your edit is kept; select the saved request again before updating."
      : queuedComposer.notice);
  if (!notice) return null;
  const failure = Boolean(queuedComposer.error || stale);
  return (
    <p
      className="pstdio-composer-queue-notice"
      data-error={failure || undefined}
      {...{ role: failure ? "alert" : "status", "aria-label": "Queued edit notice" }}
    >
      {notice}
    </p>
  );
};
