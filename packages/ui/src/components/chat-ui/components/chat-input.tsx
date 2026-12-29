import { Box, Flex, useSlotRecipe } from "@chakra-ui/react";
import { type MouseEvent, type ReactNode, type Ref, useContext, useImperativeHandle, useRef, useState } from "react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { chatComposerRecipe } from "@/theme/recipes/chat-composer";
import { type PromptCommand, PromptEditor } from "../../rich-text";
import type { PromptSelectionSnapshot } from "../../rich-text/prompt-input/plugins/preserve-selection-plugin";
import { ReferenceSearchContext } from "../../rich-text/shared/reference-context";
import { createSerializedPromptState } from "../utils/editor-state";
import { ChatInputActionRow } from "./chat-input-action-row";
import {
  type ChatInputAction,
  resolveChatInputButtonAction,
  resolveChatInputKeyboardAction,
} from "./chat-input-actions";
import { createAttachmentEventHandlers, DEFAULT_TEXT_ATTACHMENT_PASTE_LINE_THRESHOLD } from "./chat-input-attachments";
import { ChatInputPlaceholder } from "./chat-input-placeholder";
import type { ChatInputQuestionPrompt, ChatInputQuestionResponse } from "./chat-input-question-prompt";
import { suggestedReplyInput } from "./chat-input-suggestion";
import type { ChatQuoteTarget } from "./chat-quote";
import { COMPOSER_CONTROL_HEIGHT } from "./composer-constants";
import { type ComposerDecision, submitComposerResponse } from "./composer-decision";
import { ComposerTakeover } from "./composer-takeover";
import { useComposerFocus } from "./use-chat-input-focus";
import { useChatInputHistory } from "./use-chat-input-history";
import { useChatInputText } from "./use-chat-input-text";
import { useComposerRequest } from "./use-composer-request";

export interface ChatInputProps {
  /**
   * Serialized editor state for the text to show. The editor adopts it whenever its text differs
   * from what the editor shows, so a host can pass its live draft. It is never echoed to `onChange`.
   */
  defaultState: string;
  /** Plain-text prompts from the active conversation, newest first. */
  recentUserMessages?: string[];
  /** Shown while the input is empty. Pass a node to show keys as key chips, such as `<PaletteShortcut binding="Enter" />`. */
  placeholder?: ReactNode;
  /** A likely reply, shown dimmed while the input is empty. Space fills it in; it is never sent by itself. */
  suggestedReply?: string;
  onSubmit?: (
    text: string,
    attachments: string[],
    questionResponse?: ChatInputQuestionResponse,
  ) => void | Promise<void>;
  onSubmitNow?: (text: string, attachments: string[]) => void | Promise<void>;
  onInterrupt?: () => void;
  onAttachFiles?: (files: File[]) => void;
  onAttachText?: (text: string) => void;
  textAttachmentPasteLineThreshold?: number;
  streaming?: boolean;
  attachedResources?: string[];
  onClearAttachments?: () => void;
  isDisabled?: boolean;
  /** Keep typing while the composer actions are disabled, such as during an attachment upload. */
  keepDraftEditableWhileDisabled?: boolean;
  /** Blocks ordinary messages while the editor stays usable. Pending questions and decisions stay available. */
  submitDisabled?: boolean;
  keepDraftVisibleForQuestion?: boolean;
  questionSubmitDisabled?: boolean;
  onChange?: (text: string) => void;
  attachmentList?: ReactNode;
  /** Model and harness controls, in a row underneath the message inside the input. */
  actions?: ReactNode;
  /** Secondary actions immediately before the submit button. */
  submitActions?: ReactNode;
  /** Attachment controls at the start of the input row. */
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

const directSubmission = (
  streaming: boolean,
  send: ChatInputProps["onSubmitNow"],
  submit: (send: NonNullable<ChatInputProps["onSubmitNow"]>) => Promise<void>,
) => (streaming && send ? () => void submit(send) : undefined);

interface EditorProps extends ChatInputProps {
  // A host can replace an unreported local edit with the same seed the editor mounted with.
  replaceDraft?: boolean;
  ariaDescription?: string;
  quoteRef?: Ref<ChatQuoteTarget>;
}

export const ChatInput = (props: ChatInputProps) => <ChatInputEditor {...props} />;

export const ChatInputEditor = (props: EditorProps) => {
  const {
    defaultState,
    recentUserMessages = [],
    onSubmit = () => {},
    onSubmitNow,
    onInterrupt,
    onAttachFiles,
    onAttachText,
    textAttachmentPasteLineThreshold = DEFAULT_TEXT_ATTACHMENT_PASTE_LINE_THRESHOLD,
    streaming = false,
    attachedResources = [],
    onClearAttachments,
    isDisabled = false,
    keepDraftEditableWhileDisabled = false,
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

  const references = useContext(ReferenceSearchContext);
  const request = useComposerRequest(questionPrompt, decision);
  const showDraftWithQuestion = request?.kind === "question" && keepDraftVisibleForQuestion;
  const occupied = Boolean(request) && !showDraftWithQuestion;

  const styles = useSlotRecipe({ recipe: chatComposerRecipe })({ attachedToTop });
  const [submitting, setSubmitting] = useState(false);
  const { editorKey, editorState, remountEditor, draft } = useChatInputText(defaultState, props.replaceDraft);
  const focus = useComposerFocus(autoFocus, focusSignal);
  const editorContainer = useRef<HTMLDivElement>(null);
  const editableWhileSubmitting =
    keepDraftEditableWhileSubmitting && !retainTextUntilAcknowledged && !onClearAttachments;
  const editingDisabled =
    (isDisabled && !keepDraftEditableWhileDisabled) || occupied || (submitting && !editableWhileSubmitting);

  const history = useChatInputHistory({
    recentUserMessages,
    readText: draft.read,
    blocked: editingDisabled,
    resetKey: String(editorKey),
    onChange,
  });

  const { editorRef } = history;
  useImperativeHandle(
    props.quoteRef,
    () => ({ enabled: !editingDisabled, quote: (text) => editorRef.current?.appendQuote(text) }),
    [editingDisabled, editorRef],
  );

  const handleContainerClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    // Portaled controls bubble through React, but own their focus outside this box.
    if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
    if (target.closest("button, input, textarea, select, a, label, [role=button], [role=combobox]")) return;
    if (occupied) return;
    focus.request();
  };

  const replaceDraftText = (value: string) => {
    remountEditor(createSerializedPromptState(value), value);
    history.change(value);
  };

  const recoverDraftFocus = () => {
    const container = editorContainer.current;
    const active = container?.ownerDocument.activeElement;
    if (container && (active === container.ownerDocument.body || container.contains(active ?? null))) focus.request();
  };

  const canSubmit = !isDisabled && !submitting && !submitDisabled && !occupied;
  const actionState = () => ({
    canInterrupt: !occupied && Boolean(onInterrupt),
    canSubmit: !submitDisabled && !occupied,
    hasQuestionPrompt: occupied,
    isDisabled: isDisabled || submitting,
    streaming,
    text: draft.read(),
  });
  const suggestion = suggestedReplyInput({
    text: props.suggestedReply,
    blocked: streaming || editingDisabled,
    ariaDescription: props.ariaDescription,
    readDraft: draft.read,
    editorRef: history.editorRef,
  });
  const messageTitle = streaming ? "Queue message" : "Send message";
  const submitMessage = async (send = onSubmit) => {
    const sentText = draft.read();
    if (!canSubmit || !sentText.trim()) return;
    history.reset();
    setSubmitting(true);
    // The conversation owns the message from the moment it is sent.
    if (!retainTextUntilAcknowledged) replaceDraftText("");
    if (editableWhileSubmitting) focus.request();
    try {
      await submitComposerResponse({
        text: sentText.trim(),
        attachments: attachedResources,
        onSubmit: send,
        onClearAttachments,
      });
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
  const submitDirectly = directSubmission(streaming, onSubmitNow, submitMessage);
  const submitDraft = () => runAction(resolveChatInputKeyboardAction(actionState()));

  const attachmentEventHandlers = createAttachmentEventHandlers({
    onAttachFiles,
    onAttachText,
    textAttachmentPasteLineThreshold,
  });

  return (
    <Box
      className="ps-chat-composer__input"
      css={styles.input}
      {...(!occupied && !showDraftWithQuestion ? attachmentEventHandlers : {})}
      onClick={handleContainerClick}
    >
      <Flex direction="column" color="fg" gap="xs">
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
        <Box display={occupied ? "none" : undefined} {...(showDraftWithQuestion ? attachmentEventHandlers : {})}>
          {attachmentList ? <Box mb="xs">{attachmentList}</Box> : null}
          <ScrollArea minW="0" maxH="10rem" showHorizontalScrollbar={false} contentProps={{ pr: "2xs" }}>
            <Flex ref={editorContainer} minH={COMPOSER_CONTROL_HEIGHT} align="center" isolation="isolate">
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
                onAcceptSuggestion={suggestion.accept}
                ariaDescription={suggestion.ariaDescription}
                placeholder={<ChatInputPlaceholder placeholder={placeholder} suggestedReply={suggestion.text} />}
                onChange={(nextText, state) => {
                  const serialized = JSON.stringify(state);
                  // Only user edits drop picks. The pre-submit clear must retain their identities until send.
                  references?.prune(nextText);
                  draft.change(nextText, serialized);
                  onEditorStateChange?.(nextText, serialized);
                  history.change(nextText);
                }}
                onSubmit={submitDirectly ?? submitDraft}
                // PromptEditor binds onSubmitNow to Command/Ctrl+Enter. In chat this always queues during a turn.
                onSubmitNow={streaming ? submitDraft : undefined}
                commands={commands}
              />
            </Flex>
          </ScrollArea>
          {/* A takeover unmounts the row so an open settings popover or menu closes with it. */}
          {!occupied && (
            <ChatInputActionRow
              attachmentActions={attachmentActions}
              actions={actions}
              controlsCss={styles.controls}
              submitActions={submitActions}
              subscribe={draft.subscribe}
              readAction={() => resolveChatInputButtonAction(actionState())}
              submitLabel={submitLabel}
              submitTitle={submitTitle}
              messageTitle={messageTitle}
              directShortcut={Boolean(submitDirectly)}
              runAction={runAction}
            />
          )}
        </Box>
      </Flex>
    </Box>
  );
};
