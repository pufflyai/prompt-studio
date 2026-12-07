import { type MouseEvent, type ReactNode, useRef, useState } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { type PromptCommand, PromptEditor } from "../../rich-text";
import type { PromptSelectionSnapshot } from "../../rich-text/prompt-input/plugins/preserve-selection-plugin";
import { createSerializedPromptState } from "../utils/editor-state";
import {
  type ChatInputAction,
  resolveChatInputButtonAction,
  resolveChatInputKeyboardAction,
} from "./chat-input-actions";
import { createAttachmentEventHandlers, DEFAULT_TEXT_ATTACHMENT_PASTE_LINE_THRESHOLD } from "./chat-input-attachments";
import type { ChatInputQuestionPrompt, ChatInputQuestionResponse } from "./chat-input-question-prompt";
import { ChatInputToolbar } from "./chat-input-toolbar";
import { type ComposerDecision, submitComposerResponse } from "./composer-decision";
import { ComposerTakeover } from "./composer-takeover";
import { useComposerFocus } from "./use-chat-input-focus";
import { useChatInputHistory } from "./use-chat-input-history";
import { useChatInputText } from "./use-chat-input-text";
import { useComposerRequest } from "./use-composer-request";
import "./chat-composer.css";

export interface ChatInputProps {
  /**
   * Serialized editor state for the text to show. The editor adopts it whenever its text differs
   * from what the editor shows, so a host can pass its live draft. It is never echoed to `onChange`.
   */
  defaultState: string;
  /** Plain-text prompts from the active conversation, newest first. */
  recentUserMessages?: string[];
  placeholder?: string;
  onSubmit?: (
    text: string,
    attachments: string[],
    questionResponse?: ChatInputQuestionResponse,
  ) => void | Promise<void>;
  onInterrupt?: () => void;
  onAttachFiles?: (files: File[]) => void;
  onAttachText?: (text: string) => void;
  textAttachmentPasteLineThreshold?: number;
  streaming?: boolean;
  attachedResources?: string[];
  onClearAttachments?: () => void;
  isDisabled?: boolean;
  /** Blocks ordinary messages while the editor stays usable. Pending questions and decisions stay available. */
  submitDisabled?: boolean;
  keepDraftVisibleForQuestion?: boolean;
  questionSubmitDisabled?: boolean;
  onChange?: (text: string) => void;
  attachmentList?: ReactNode;
  actions?: ReactNode;
  /** Secondary actions immediately before the submit button. */
  submitActions?: ReactNode;
  /** Attachment controls shown only while editing a message draft. */
  attachmentActions?: ReactNode;
  attachedToTop?: boolean;
  questionPrompt?: ChatInputQuestionPrompt;
  decision?: ComposerDecision;
  autoFocus?: boolean;
  focusSignal?: number;
  submitTitle?: string;
  submitLabel?: string;
  initialSelection?: PromptSelectionSnapshot;
  onSelectionChange?: (selection: PromptSelectionSnapshot) => void;
  onEditorStateChange?: (text: string, state: string) => void;
  retainTextUntilAcknowledged?: boolean;
  /** Use when the host owns attachments and restores failed submissions to its live draft. */
  keepDraftEditableWhileSubmitting?: boolean;
  commands?: PromptCommand[];
}

const ChatInputPlaceholder = (props: { placeholder?: string }) => {
  const { placeholder } = props;
  if (!placeholder) return null;

  return <span className="pstdio-composer-placeholder">{placeholder}</span>;
};

export const ChatInput = (props: ChatInputProps) => {
  const {
    defaultState,
    recentUserMessages = [],
    onSubmit = () => {},
    onInterrupt,
    onAttachFiles,
    onAttachText,
    textAttachmentPasteLineThreshold = DEFAULT_TEXT_ATTACHMENT_PASTE_LINE_THRESHOLD,
    streaming = false,
    attachedResources = [],
    onClearAttachments,
    isDisabled = false,
    submitDisabled = false,
    keepDraftVisibleForQuestion = false,
    questionSubmitDisabled = false,
    onChange,
    placeholder,
    attachmentList,
    actions,
    submitActions,
    attachmentActions,
    attachedToTop = false,
    questionPrompt,
    decision,
    autoFocus = false,
    focusSignal = 0,
    submitTitle,
    submitLabel,
    initialSelection,
    onSelectionChange,
    onEditorStateChange,
    retainTextUntilAcknowledged = false,
    keepDraftEditableWhileSubmitting = false,
    commands = [],
  } = props;

  const request = useComposerRequest(questionPrompt, decision);
  const showDraftWithQuestion = request?.kind === "question" && keepDraftVisibleForQuestion;
  const occupied = Boolean(request) && !showDraftWithQuestion;

  const [submitting, setSubmitting] = useState(false);
  const { editorKey, editorState, remountEditor, setEditorState, setText, text } = useChatInputText(defaultState);
  const focus = useComposerFocus(autoFocus, focusSignal);
  const editorContainer = useRef<HTMLDivElement>(null);
  const editableWhileSubmitting =
    keepDraftEditableWhileSubmitting && !retainTextUntilAcknowledged && !onClearAttachments;
  const editingDisabled = isDisabled || occupied || (submitting && !editableWhileSubmitting);

  const history = useChatInputHistory({
    recentUserMessages,
    text,
    blocked: editingDisabled,
    resetKey: String(editorKey),
    onChange: (value) => {
      setText(value);
      onChange?.(value);
    },
  });

  const handleContainerClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    // Portaled controls bubble through React, but own their focus outside this box.
    if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
    if (target.closest("button, input, textarea, select, a, label, [role=button], [role=combobox]")) return;
    if (occupied) return;
    focus.request();
  };

  const replaceDraftText = (value: string) => {
    remountEditor(createSerializedPromptState(value));
    history.change(value);
  };

  const recoverDraftFocus = () => {
    const container = editorContainer.current;
    const active = container?.ownerDocument.activeElement;
    if (container && (active === container.ownerDocument.body || container.contains(active ?? null))) focus.request();
  };

  const canSubmit = !isDisabled && !submitting && !submitDisabled && !occupied;
  const actionState = {
    canInterrupt: !occupied && Boolean(onInterrupt),
    canSubmit: !submitDisabled && !occupied,
    hasQuestionPrompt: occupied,
    isDisabled: isDisabled || submitting,
    streaming,
    text,
  };
  const buttonAction = resolveChatInputButtonAction(actionState);
  const messageTitle = streaming ? "Queue message" : "Send message";
  const submitMessage = async () => {
    if (!canSubmit || !text.trim()) return;
    const sentText = text;
    history.reset();
    setSubmitting(true);
    // The conversation owns the message from the moment it is sent.
    if (!retainTextUntilAcknowledged) replaceDraftText("");
    if (editableWhileSubmitting) focus.request();
    try {
      await submitComposerResponse({ text: text.trim(), attachments: attachedResources, onSubmit, onClearAttachments });
    } catch {
      if (!retainTextUntilAcknowledged && !editableWhileSubmitting) replaceDraftText(sentText);
      recoverDraftFocus();
    } finally {
      setSubmitting(false);
      if (!editableWhileSubmitting) focus.request();
    }
  };

  const runAction = (action: ChatInputAction) => {
    if (action === "interrupt") onInterrupt?.();
    if (action === "submit") void submitMessage();
  };

  const attachmentEventHandlers = createAttachmentEventHandlers({
    onAttachFiles,
    onAttachText,
    textAttachmentPasteLineThreshold,
  });

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Clicking the surrounding space focuses the editor.
    // biome-ignore lint/a11y/useKeyWithClickEvents: Keyboard users can focus the editor directly.
    <div
      className="ps-chat-composer__input"
      data-attached-to-top={attachedToTop || undefined}
      {...(!occupied && !showDraftWithQuestion ? attachmentEventHandlers : {})}
      onClick={handleContainerClick}
    >
      <div className="pstdio-composer-input-content">
        <ComposerTakeover
          request={request}
          question={questionPrompt}
          decision={decision}
          actions={occupied ? actions : undefined}
          disabled={isDisabled}
          questionSubmitDisabled={questionSubmitDisabled || submitting}
          onSubmit={(answer, response) =>
            submitComposerResponse({
              text: answer,
              response,
              attachments: attachedResources,
              onSubmit,
              onClearAttachments,
            })
          }
        />
        {/* Keep the editor mounted so a takeover preserves selection, composition and undo history. */}
        <div hidden={occupied} {...(showDraftWithQuestion ? attachmentEventHandlers : {})}>
          {attachmentList ? <div style={{ marginBottom: "var(--pstdio-space-md)" }}>{attachmentList}</div> : null}
          <ScrollArea
            showHorizontalScrollbar={false}
            contentProps={{ style: { paddingInlineEnd: "var(--pstdio-space-2xs)" } }}
            style={{ maxHeight: "10rem" }}
          >
            <div ref={editorContainer} className="pstdio-composer-editor">
              <PromptEditor
                key={editorKey}
                ref={history.editorRef}
                onRecallPrevious={history.recallPrevious}
                onRecallNext={history.recallNext}
                defaultState={editorState}
                initialSelection={initialSelection}
                onSelectionChange={onSelectionChange}
                isEditable={!editingDisabled}
                focusRequested={focus.requested}
                onFocusRequestComplete={focus.complete}
                placeholder={<ChatInputPlaceholder placeholder={placeholder} />}
                onChange={(nextText, state) => {
                  setEditorState(JSON.stringify(state));
                  onEditorStateChange?.(nextText, JSON.stringify(state));
                  history.change(nextText);
                }}
                onSubmit={() => runAction(resolveChatInputKeyboardAction(actionState))}
                commands={commands}
              />
            </div>
          </ScrollArea>
        </div>
        {!occupied ? (
          <ChatInputToolbar
            actions={
              <>
                {attachmentActions}
                {actions}
              </>
            }
            questionPrompt={false}
            skipDisabled={false}
            skipTitle=""
            onSkip={() => {}}
            buttonAction={buttonAction}
            submitTitle={submitTitle}
            submitLabel={submitLabel}
            submitActions={submitActions}
            messageTitle={messageTitle}
            runAction={runAction}
          />
        ) : null}
      </div>
    </div>
  );
};
