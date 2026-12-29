import { Flex, useRecipe } from "@chakra-ui/react";
import { MessageCircleIcon } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { EmptyState } from "@/components/primitives/empty-state";
import type { PromptCommand } from "@/components/rich-text";
import { ViewLayout } from "@/components/view-layout";
import { chatPanelRecipe } from "@/theme/recipes/chat-panel";
import { indexChatImageSources } from "../links/chat-image-sources";
import type { ChatLinkProps } from "../links/chat-link";
import { ChatLinkProvider } from "../links/chat-link-context";
import { ChatPrimitives } from "./ai-conversation";
import { AutoScroll } from "./auto-scroll";
import { getRecentUserPrompts } from "./chat-input-history";
import type { ChatInputQuestionPrompt, ChatInputQuestionResponse } from "./chat-input-question-prompt";
import { ChatMessageList } from "./chat-message-list";
import { buildChatTranscript } from "./chat-message-rows";
import { ChatOutlineHost } from "./chat-outline";
import { type ChatInputDraftSource, ChatPanelComposer } from "./chat-panel-composer";
import { ChatQuestionNavigationContext, useChatQuestionNavigation } from "./chat-question-navigation";
import { ChatQuoteAction, type ChatQuoteTarget } from "./chat-quote";
import type { ComposerDecision } from "./composer-decision";
import type { QueuedFollowUp, SessionMessage } from "./message-types";
import type { QueuedFollowUpMoveDirection } from "./queued-follow-up-list-state";
import { useChatVisibility } from "./use-chat-visibility";
import { ChatTurnActivity } from "./working-indicator";

/** Full conversation shell for agent sessions, including messages, input, attachments, and host-provided slots. */
export interface ChatPanelProps extends ChatLinkProps {
  /** Stable conversation identity used to reset ready state when switching sessions. */
  conversationKey?: string;
  /** Increment to reveal the latest response without remounting the composer. */
  revealLatest?: number;
  /**
   * Whether the reader is viewing this conversation. Defaults to true. When the reader returns,
   * the transcript scrolls to the latest reply only if messages changed while they were away.
   */
  reading?: boolean;
  messages: SessionMessage[];
  /** IDs intersecting the settled conversation viewport, excluding virtual overscan. */
  onVisibleMessageIdsChange?: (ids: string[]) => void;
  /** The exact question currently mounted in the composer. */
  onVisibleQuestionChange?: (id: string | undefined) => void;
  /** Submitted input for prompt recall while receipt handoff differs from the displayed transcript. Defaults to messages. */
  historyMessages?: SessionMessage[];
  loading?: boolean;
  streaming?: boolean;
  /** Hide response activity between turns without disabling controls for the open run. */
  turnIdle?: boolean;
  /** Current run start in milliseconds. Without an anchor, elapsed time starts when streaming mounts. */
  streamingStartedAt?: number;
  emptyStateTitle: string;
  emptyStateDescription: string;
  emptyStateContent?: ReactNode;
  loaderComponent?: ReactNode;
  chatInputPlaceholder: string;
  /** A likely reply offered in the empty composer. Space fills it in. */
  suggestedReply?: string;
  chatInputDefaultValue?: string;
  /** Subscribe to text changes in the composer without updating the transcript. */
  chatInputDraft?: ChatInputDraftSource;
  /** Gate ordinary submission using the current draft text. */
  canSubmitDraft?: (text: string) => boolean;
  onSubmitMessage?: (
    text: string,
    attachments: string[],
    questionResponse?: ChatInputQuestionResponse,
  ) => void | Promise<void>;
  onSubmitNow?: (text: string, attachments: string[]) => void | Promise<void>;
  onInterrupt?: () => void;
  /** Open an independent conversation through the selected agent reply. */
  onForkMessage?: (messageId: string) => void | Promise<void>;
  forkDisabledReason?: string;
  onAttachFiles?: (files: File[]) => void;
  onAttachText?: (text: string) => void;
  onChatInputChange?: (text: string) => void;
  /** Controls shared by the message and question toolbars (model, params). */
  actions?: ReactNode;
  /** Attachment controls shown only while editing a message draft. */
  attachmentActions?: ReactNode;
  composerHeader?: ReactNode;
  /** Replaces message entry and queue controls, retaining the workspace header, drafts, and pending responses. */
  composerFallback?: ReactNode;
  /** Show queued messages read-only above `composerFallback`, for a conversation another device runs. */
  readOnlyQueue?: boolean;
  /** Hide the entire composer while keeping conversation history and empty-state guidance visible. */
  hideComposer?: boolean;
  attachedResources?: string[];
  onClearAttachments?: () => void;
  attachmentList?: ReactNode;
  approvalPrompt?: ReactNode;
  /** Whether the approval slot is currently showing an active prompt. */
  approvalActive?: boolean;
  /** Problems shown at the end of the conversation, such as a failed load or a message that was not sent. Without messages, they appear above the empty state. */
  conversationNotices?: ReactNode;
  /** Optional workspace status/control surface rendered above the conversation viewport. */
  workspaceHub?: ReactNode;
  workspaceInitializing?: boolean;
  inputDisabled?: boolean;
  keepDraftEditableWhileDisabled?: boolean;
  keepDraftEditableWhileSubmitting?: boolean;
  /** Blocks ordinary messages while the editor stays usable. Pending questions and decisions stay available. */
  submitDisabled?: boolean;
  /** Show a question from history alongside the draft while signing in. */
  showAgentQuestionAlongsideDraft?: boolean;
  /** Blocks replies to questions from conversation history while choices remain editable. */
  agentQuestionSubmitDisabled?: boolean;
  /** Keep agent requests from taking over the draft when the execution target is unavailable. */
  composerRequestsDisabled?: boolean;
  chatInputQuestionPrompt?: ChatInputQuestionPrompt;
  composerDecision?: ComposerDecision;
  chatInputAutoFocus?: boolean;
  queuedFollowUps?: QueuedFollowUp[];
  onQueuedFollowUpUpdate?: (itemId: string, prompt: string) => void | Promise<void>;
  /** Submit the retained edit's settings and files as a new request. */
  onQueuedFollowUpCreate?: (itemId: string, prompt: string) => void | Promise<void>;
  /** Move the retained edit's settings and files into the normal draft before its text changes. */
  onQueuedFollowUpRestoreDraft?: (itemId: string) => void;
  /** Allow recovery only when the normal draft has no files or uploads and the host can transfer the edit. */
  canRestoreQueuedEditToDraft?: boolean;
  onQueuedFollowUpSelect?: (item: QueuedFollowUp | null, editKey?: string) => void;
  onQueuedFollowUpDiscard?: (itemId: string) => void;
  onQueuedFollowUpSteer?: (item: QueuedFollowUp) => void | Promise<void>;
  onQueuedFollowUpCombine?: (source: QueuedFollowUp, target: QueuedFollowUp) => void | Promise<void>;
  queueSteeringUnavailableReason?: string | null;
  unsavedQueueItemIds?: string[];
  /** Edit keys from onQueuedFollowUpSelect with unsaved settings or attachments. */
  unsavedQueueEditKeys?: string[];

  onQueuedFollowUpRemove?: (itemId: string, item?: QueuedFollowUp) => void;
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
  chatInputCommands?: PromptCommand[];
}

const agentQuestionComposerProps = (
  activePrompt: ChatInputQuestionPrompt | undefined,
  hostPrompt: ChatInputQuestionPrompt | undefined,
  showDraft: boolean,
  blockSubmission: boolean,
) => {
  const isAgentQuestion = Boolean(activePrompt && activePrompt !== hostPrompt);
  return {
    keepDraftVisibleForQuestion: showDraft && isAgentQuestion,
    questionSubmitDisabled: blockSubmission && isAgentQuestion,
  };
};

export const ChatPanel = (props: ChatPanelProps) => {
  const {
    conversationKey,
    linkHandler,
    messages,
    loading = false,
    streaming = false,
    streamingStartedAt,
    chatInputPlaceholder,
    chatInputDefaultValue = "",
    onSubmitMessage,
    onInterrupt,
    onAttachFiles,
    onAttachText,
    onChatInputChange,
    actions,
    attachmentActions,
    composerHeader,
    composerFallback,
    readOnlyQueue,
    hideComposer = false,
    attachedResources,
    onClearAttachments,
    attachmentList,
    approvalPrompt,
    approvalActive = false,
    conversationNotices,
    workspaceHub,
    workspaceInitializing = false,
    inputDisabled = false,
    keepDraftEditableWhileSubmitting,
    submitDisabled = false,
    showAgentQuestionAlongsideDraft = false,
    agentQuestionSubmitDisabled = false,
    composerRequestsDisabled,
    chatInputQuestionPrompt,
    composerDecision,
    chatInputAutoFocus = false,
    historyMessages = messages,
    queuedFollowUps = [],
    chatInputCommands = [],
  } = props;

  const [outlineHost, setOutlineHost] = useState<HTMLDivElement | null>(null);
  const [quoteTarget, setQuoteTarget] = useState<ChatQuoteTarget | null>(null);
  const [workspaceActivityHost, setWorkspaceActivityHost] = useState<HTMLDivElement | null>(null);
  const panelStyles = useRecipe({ recipe: chatPanelRecipe })();
  const outlineStyles = useRecipe({ key: "chatOutline" })();
  const { messages: merged, rows } = useMemo(() => buildChatTranscript(messages, streaming), [messages, streaming]);
  const hasMessages = merged.length > 0;
  const hasOutline = merged.length > 2 && rows.some((row) => row.type === "user");
  const messageListKey = conversationKey ?? merged[0]?.id;
  const messageListIdentity = hasMessages ? (messageListKey ?? "active-conversation") : null;
  const [readyMessageListKey, setReadyMessageListKey] = useState<string | null>(null);
  const showLoadingState = !hasMessages && loading;
  const defaultEmptyContent = (
    <EmptyState
      icon={<MessageCircleIcon size={48} strokeWidth={1.5} />}
      title={props.emptyStateTitle}
      description={props.emptyStateDescription}
    />
  );
  const emptyContent = showLoadingState ? props.loaderComponent : (props.emptyStateContent ?? defaultEmptyContent);
  const hasWorkspaceHub = Boolean(workspaceHub);
  const questionNavigation = useChatQuestionNavigation(messages, {
    conversationKey: conversationKey ?? messages[0]?.id,
    disabled: composerRequestsDisabled && !showAgentQuestionAlongsideDraft,
    hostPrompt: composerRequestsDisabled ? undefined : chatInputQuestionPrompt,
  });
  const activeQuestionPrompt = questionNavigation.activePrompt;
  const questionComposer = agentQuestionComposerProps(
    activeQuestionPrompt,
    chatInputQuestionPrompt,
    showAgentQuestionAlongsideDraft,
    agentQuestionSubmitDisabled,
  );
  const showWorkingIndicator =
    streaming && !props.turnIdle && !workspaceInitializing && !activeQuestionPrompt && !approvalActive;
  const isMessageViewportReady = !messageListIdentity || readyMessageListKey === messageListIdentity;
  const onVisibleMessageIdsChange = useChatVisibility(
    props,
    isMessageViewportReady,
    activeQuestionPrompt?.callId,
    rows,
  );
  return (
    <ChatLinkProvider handler={linkHandler}>
      <ChatQuestionNavigationContext value={questionNavigation.value}>
        <Flex className="ps-chat-panel" css={panelStyles}>
          <ViewLayout
            name="chat"
            parts={{
              transcript: (
                <ChatPrimitives.Root key={messageListKey} containerType="inline-size" minW="50%" css={outlineStyles}>
                  <AutoScroll
                    revealLatest={props.revealLatest}
                    conversationKey={messageListKey ?? null}
                    messages={merged}
                    reading={props.reading}
                  />
                  <ChatPrimitives.Viewport visibility={isMessageViewportReady ? "visible" : "hidden"}>
                    <ChatTurnActivity
                      reading={props.reading}
                      ready={isMessageViewportReady}
                      running={streaming}
                      visible={showWorkingIndicator}
                      workspaceActivityHost={workspaceActivityHost}
                      startedAt={streamingStartedAt}
                      rows={rows}
                      messages={messages}
                    >
                      {hasMessages ? (
                        <>
                          <ChatMessageList
                            key={messageListIdentity}
                            imageHistory={indexChatImageSources(messages, linkHandler)}
                            outlineHost={outlineHost}
                            rows={rows}
                            hideActiveQuestionForms={Boolean(activeQuestionPrompt)}
                            onReady={() => setReadyMessageListKey(messageListIdentity)}
                            onVisibleMessageIdsChange={onVisibleMessageIdsChange}
                            onForkMessage={props.onForkMessage}
                            forkDisabledReason={props.forkDisabledReason}
                          />
                          {conversationNotices}
                        </>
                      ) : (
                        <>
                          {conversationNotices}
                          {emptyContent}
                        </>
                      )}
                    </ChatTurnActivity>
                  </ChatPrimitives.Viewport>
                  {isMessageViewportReady ? (
                    <ChatPrimitives.ScrollToBottom aria-label="Scroll to latest message" />
                  ) : null}
                  <ChatQuoteAction target={quoteTarget} />
                  <ChatOutlineHost enabled={isMessageViewportReady && hasOutline} onAvailable={setOutlineHost} />
                </ChatPrimitives.Root>
              ),
              composer: (
                <ChatPanelComposer
                  hidden={hideComposer}
                  approvalPrompt={approvalPrompt}
                  conversationKey={conversationKey ?? messages[0]?.id}
                  recentUserMessages={getRecentUserPrompts(historyMessages)}
                  actions={actions}
                  attachmentActions={attachmentActions}
                  composerHeader={composerHeader}
                  composerFallback={composerFallback}
                  readOnlyQueue={readOnlyQueue}
                  attachedResources={attachedResources}
                  attachmentList={attachmentList}
                  chatInputAutoFocus={chatInputAutoFocus}
                  chatInputPlaceholder={chatInputPlaceholder}
                  suggestedReply={props.suggestedReply}
                  chatInputQuestionPrompt={activeQuestionPrompt}
                  {...questionComposer}
                  composerDecision={
                    composerRequestsDisabled || questionNavigation.prompt ? undefined : composerDecision
                  }
                  chatInputCommands={chatInputCommands}
                  hasWorkspaceHub={hasWorkspaceHub}
                  inputDisabled={inputDisabled}
                  keepDraftEditableWhileDisabled={props.keepDraftEditableWhileDisabled}
                  keepDraftEditableWhileSubmitting={keepDraftEditableWhileSubmitting}
                  submitDisabled={submitDisabled}
                  onAttachFiles={onAttachFiles}
                  onAttachText={onAttachText}
                  onClearAttachments={onClearAttachments}
                  onInterrupt={onInterrupt}
                  onQueuedFollowUpMove={props.onQueuedFollowUpMove}
                  onQueuedFollowUpRemove={props.onQueuedFollowUpRemove}
                  onQueuedFollowUpUpdate={props.onQueuedFollowUpUpdate}
                  onQueuedFollowUpSteer={props.onQueuedFollowUpSteer}
                  onQueuedFollowUpCombine={props.onQueuedFollowUpCombine}
                  queueSteeringUnavailableReason={props.queueSteeringUnavailableReason}
                  unsavedQueueItemIds={props.unsavedQueueItemIds}
                  draftSource={props.chatInputDraft}
                  canSubmitDraft={props.canSubmitDraft}
                  composerInput={{
                    defaultValue: chatInputDefaultValue,
                    unsavedEditKeys: props.unsavedQueueEditKeys,
                    onChange: onChatInputChange,
                    onSubmit: onSubmitMessage,
                    onUpdate: props.onQueuedFollowUpUpdate,
                    onCreate: props.onQueuedFollowUpCreate,
                    onRestoreDraft: props.onQueuedFollowUpRestoreDraft,
                    canRestoreDraft: props.canRestoreQueuedEditToDraft,
                    disabled: inputDisabled,
                    onSelect: props.onQueuedFollowUpSelect,
                    onDiscard: props.onQueuedFollowUpDiscard,
                  }}
                  onSubmitNow={props.onSubmitNow}
                  queuedFollowUps={queuedFollowUps}
                  streaming={streaming}
                  workspaceHub={workspaceHub}
                  workspaceActivityRef={setWorkspaceActivityHost}
                  quoteRef={setQuoteTarget}
                />
              ),
            }}
          />
        </Flex>
      </ChatQuestionNavigationContext>
    </ChatLinkProvider>
  );
};
