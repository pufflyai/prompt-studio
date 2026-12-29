import { Box } from "@chakra-ui/react";
import type { ChatRendererSnapshot } from "@pstdio/sdk/extensions";
import { ReferenceSearchContext } from "@pstdio/ui";
import { type ChatLinkHandler, ChatPanel } from "@pstdio/ui/chat-ui";
import { type ComponentProps, type ComponentType, useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { workbenchText } from "@/workbench/model/shared/localization";
import { visibleChatDraftAttachments } from "../../extension-host/contributions/chat-pending-submission";
import type { ChatSession } from "../../extension-host/contributions/chat-session";
import type { CommandParamFieldRenderer } from "../../shell/command-palette/command-param-field";
import { useComposerReferences } from "../../shell/resource-links/composer-references";
import { queuedReferenceHandlers } from "./chat-references";
import { runNativeChatAction } from "./native-chat-action";
import {
  NativeChatAttachmentActions,
  NativeChatAttachmentList,
  nativeChatTextAttachment,
  uploadNativeChatAttachments,
} from "./native-chat-attachments";
import { nativeChatComposerAvailability } from "./native-chat-composer";
import {
  NativeChatControls,
  NativeChatHarnessControls,
  nativeChatApproval,
  nativeChatCommands,
  nativeChatDecision,
} from "./native-chat-controls";
import { nativeChatSendHandlers } from "./native-chat-direct-send";
import type { NativeChatHostProps, NativeChatHostServices } from "./native-chat-host";
import {
  type NativeQueueMutation,
  projectQueuedFollowUps,
  queuedChatGestures,
  useNativeQueueEdits,
} from "./native-chat-queue";
import { NativeChatComposerHeader, NativeChatNotices } from "./native-chat-status";
import { NativeChatWorkspace } from "./native-chat-workspace";
import { followRevealRequests } from "./reveal-latest";
import { useNativeChatActions } from "./use-native-chat-actions";
import { useNativeChatObservation } from "./use-native-chat-observation";
import { type NativeChatPresentation, useNativeChatPresentation } from "./use-native-chat-presentation";

interface NativeChatViewProps extends NativeChatHostServices {
  workbench?: import("../../model").WorkbenchCore;
  resource?: import("@pstdio/sdk/extensions").ResourceRef;
  Host?: ComponentType<NativeChatHostProps>;
  extensionId?: string;
  session: ChatSession;
  action: Parameters<ChatSession["run"]>[1];
  linkHandler?: ChatLinkHandler;
  sourceRegion?: NativeChatHostProps["sourceRegion"];
  sourcePlacement?: NativeChatHostProps["sourcePlacement"];
  conversationKey: string;
  observe?: (session: ChatSession) => () => void;
  resolve?: () => NativeChatPresentation | undefined;
  /** Hidden retained presentations must not request composer focus. */
  visible?: boolean;
  placementOpen?: boolean;
  placementSelected?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  renderParamField?: CommandParamFieldRenderer;
}

const nativeChatAttachmentHandlers = (readOnly: boolean | undefined, upload: (files: File[]) => Promise<void>) =>
  readOnly
    ? {}
    : {
        onAttachFiles: (files: File[]) => void upload(files).catch(() => undefined),
        onAttachText: nativeChatTextAttachment(upload),
      };

const PassthroughChatHost = ({ children }: NativeChatHostProps) => children({});

export const NativeChatView = (props: NativeChatViewProps) => (
  <Box position="relative" h="full" minH="0" minW="0" overflow="hidden">
    {/* Chat owns its viewport; transcript height must not grow the outer region. */}
    <Box position="absolute" inset="0" minH="0" minW="0" overflow="hidden">
      <NativeChatContent {...props} />
    </Box>
  </Box>
);

const NativeChatContent = (props: NativeChatViewProps) => {
  // The reader is on this conversation only while its placement is open, selected and shown.
  const reading = props.visible !== false && props.placementOpen !== false && props.placementSelected !== false;
  const { key, ...presentation } = useNativeChatPresentation({
    initial: {
      session: props.session,
      action: props.action,
      linkHandler: props.linkHandler,
      key: props.conversationKey,
    },
    resolve: props.resolve,
    observe: props.observe,
    visible: props.visible,
  });
  const unresolved = useUnresolvedSubmission(presentation.session);
  return (
    <NativeChatConversation
      key={key}
      {...props}
      {...presentation}
      conversationKey={key}
      reading={reading}
      unresolved={unresolved}
    />
  );
};

const useUnresolvedSubmission = (session: ChatSession) => {
  const subscribe = useCallback(
    (changed: () => void) => {
      const stopSubmissions = session.subscribeSubmissions(changed);
      const stopView = session.subscribeToView(changed);
      return () => {
        stopSubmissions();
        stopView();
      };
    },
    [session],
  );
  return useSyncExternalStore(subscribe, session.hasUnresolvedSubmission, session.hasUnresolvedSubmission);
};

const chatRunProps = (conversation: ChatRendererSnapshot, run: ChatSession["run"], stopping: boolean) => ({
  streaming: conversation.streaming,
  streamingStartedAt: conversation.streamingStartedAt,
  turnIdle: conversation.turnIdle,
  onInterrupt:
    conversation.streaming && !conversation.readOnly && !stopping
      ? () => void run({ type: "stop" }).catch(() => undefined)
      : undefined,
});

// A reply answers one message. Once anything follows it, sent or streamed, the suggestion is stale.
const currentSuggestedReply = (conversation: ChatRendererSnapshot, messages: { id: string; role: string }[]) => {
  const { suggestedReply, streaming, readOnly } = conversation;
  if (!suggestedReply || streaming || readOnly) return undefined;
  // Harnesses end a turn with system messages such as token usage, which nobody replies to.
  const latest = messages.filter((message) => message.role !== "system").at(-1);
  return latest?.id === suggestedReply.messageId ? suggestedReply.text : undefined;
};

const NativeChatConversation = (
  props: NativeChatViewProps & {
    reading: boolean;
    unresolved: boolean;
  },
) => {
  const { session, conversationKey, renderParamField, unresolved, sourceRegion, sourcePlacement } = props;
  const state = useSyncExternalStore(session.subscribeToView, session.getViewSnapshot, session.getViewSnapshot);
  const { conversation, draft, messages, queuedFollowUps, pending, loading, initializing, sending } = state;
  const [reveal, setReveal] = useState(0);
  const { workbench, resource } = props;
  useEffect(() => {
    if (!workbench || resource?.type !== "session") return;
    return followRevealRequests(workbench, resource.id, () => setReveal((previous) => previous + 1));
  }, [workbench, resource?.type, resource?.id]);
  const observation = useNativeChatObservation(props, state);
  const pendingActions = useNativeChatActions(session, conversation);
  const run: ChatSession["run"] = (action, _handler, _send, submitted) =>
    runNativeChatAction(session, action, props.action, Boolean(selected), submitted);
  const [uploading, setUploading] = useState(0);
  const { selected, selectedKey, edits, setEdits, selectEdit, clearSelectedEdit } = useNativeQueueEdits(draft);
  const references = useComposerReferences(
    props.workbench,
    props.extensionId === "pstdio.session-browser" ? props.resource : undefined,
    selectedKey ? edits[selectedKey]?.referenceDraft : session,
  );
  const referenceProject = references ? props.resource?.projectId : undefined;
  const activeDraft = selectedKey && edits[selectedKey] ? { ...draft, ...edits[selectedKey] } : draft;
  const values = activeDraft.values;
  const attachments = visibleChatDraftAttachments(activeDraft.attachments, selected ? undefined : pending);
  const changeActive = (update: Partial<typeof activeDraft>) => {
    if (!selectedKey) return session.changeDraft(update);
    setEdits((current) => ({
      ...current,
      [selectedKey]: { ...current[selectedKey], values, attachments, ...update, dirty: true },
    }));
  };
  const upload = async (files: File[]) => {
    setUploading((count) => count + files.length);
    const target = selectedKey;
    try {
      await uploadNativeChatAttachments(files, run, props.extensionId, (attachment) => {
        if (target)
          setEdits((current) => {
            const currentDraft = current[target] ?? { values, attachments: [] };
            return {
              ...current,
              [target]: { ...currentDraft, attachments: [...currentDraft.attachments, attachment], dirty: true },
            };
          });
        else session.changeDraft({ attachments: [...session.getSnapshot().draft.attachments, attachment] });
      });
    } catch (error) {
      session.reportError(error);
    } finally {
      setUploading((count) => count - files.length);
    }
  };
  const queue: NativeQueueMutation = (operation, item, extra = {}) =>
    run({ type: "queue", operation, item, ...extra, values, attachments }).then(() => undefined);
  const forkMessage = conversation.fork
    ? (messageId: string) => run({ type: "fork", messageId }).then(() => undefined)
    : undefined;
  const Host = props.Host ?? PassthroughChatHost;
  const approval = nativeChatApproval(conversation, run, session.reportError);
  const content = (
    <Host
      session={session}
      values={values}
      attachments={attachments}
      extensionId={props.extensionId}
      linkHandler={props.linkHandler}
      {...{ sourceRegion, sourcePlacement }}
    >
      {(host) => {
        const availability = nativeChatComposerAvailability({
          conversation,
          account: host.account,
          sending,
          resource: props.resource,
          unresolved,
          uploading: uploading > 0,
          editingQueue: Boolean(selected),
        });
        const controlProps = {
          run,
          reconnect: session.reconnect,
          conversation,
          draft: activeDraft,
          editingQueuedRequest: Boolean(selected),
          unavailable: host.account?.blocked,
          initializing,
          renderParamField,
          changeValues: (next) => changeActive({ values: next }),
        } satisfies ComponentProps<typeof NativeChatControls>;
        return (
          <ChatPanel
            conversationKey={conversationKey}
            revealLatest={reveal}
            reading={props.reading}
            onVisibleMessageIdsChange={observation.onVisibleMessageIdsChange}
            onVisibleQuestionChange={observation.onVisibleQuestionChange}
            linkHandler={host.linkHandler ?? props.linkHandler}
            messages={host.messages ?? messages}
            historyMessages={state.historyMessages}
            onForkMessage={forkMessage}
            forkDisabledReason={
              conversation.fork?.disabledReason ??
              (conversation.readOnly ? workbenchText("conversationReadOnly") : undefined)
            }
            loading={loading}
            emptyStateContent={host.account?.setup ?? host.account?.progress}
            emptyStateTitle={props.emptyTitle ?? workbenchText("noMessages")}
            emptyStateDescription={props.emptyDescription ?? workbenchText("startSessionWithMessage")}
            chatInputPlaceholder={workbenchText("replyToAgent")}
            suggestedReply={currentSuggestedReply(conversation, messages)}
            chatInputAutoFocus={props.visible !== false}
            chatInputDraft={session.draftText}
            canSubmitDraft={host.account?.blocked ? (text) => host.account?.isCommand(text) === true : undefined}
            onChatInputChange={(text) => {
              session.changeDraft({ text });
              if (/(?:^|\s)\/$/.test(text)) host.refreshSkills?.();
            }}
            {...chatRunProps(conversation, run, Boolean(pendingActions.stop))}
            {...availability}
            readOnlyQueue={conversation.readOnly || conversation.queueReadOnly}
            agentQuestionSubmitDisabled={availability.agentQuestionSubmitDisabled || Boolean(pendingActions.approval)}
            queueSteeringUnavailableReason={conversation.queueSteeringUnavailableReason}
            {...nativeChatSendHandlers({
              references,
              host,
              session,
              conversation,
              resource: props.resource,
              draft: { attachments, values },
              restoreFailedDraft: availability.keepDraftEditableWhileSubmitting,
              run,
              approval,
            })}
            chatInputQuestionPrompt={approval?.prompt}
            chatInputCommands={
              availability.composerRequestsDisabled || unresolved
                ? []
                : nativeChatCommands(conversation, host.account, run, values, host.skillCommands)
            }
            composerDecision={nativeChatDecision(
              conversation,
              <NativeChatHarnessControls {...controlProps} />,
              run,
              values,
              sending,
            )}
            workspaceHub={
              <NativeChatWorkspace
                conversation={conversation}
                draft={activeDraft}
                initializing={initializing || Boolean(selected)}
                run={run}
                changeValues={(next) =>
                  changeActive({
                    values: typeof next === "function" ? next(session.getSnapshot().draft.values) : next,
                  })
                }
              />
            }
            actions={<NativeChatControls {...controlProps} />}
            composerHeader={
              <NativeChatComposerHeader
                state={state}
                session={session}
                unresolved={unresolved}
                startingSession={props.resource?.type === "session-draft"}
              />
            }
            conversationNotices={<NativeChatNotices host={host} state={state} />}
            {...nativeChatAttachmentHandlers(conversation.readOnly, upload)}
            attachmentActions={
              <NativeChatAttachmentActions disabled={Boolean(conversation.readOnly) || uploading > 0} upload={upload} />
            }
            attachmentList={
              attachments.length ? (
                <NativeChatAttachmentList
                  attachments={attachments}
                  resolvedAttachments={host.attachments}
                  disabled={Boolean(conversation.readOnly)}
                  remove={(id) =>
                    // A shared file may still belong to a queue edit; remove only its draft reference.
                    changeActive({ attachments: attachments.filter((attachment) => attachment.id !== id) })
                  }
                />
              ) : undefined
            }
            queuedFollowUps={projectQueuedFollowUps(queuedFollowUps, pendingActions.queue, referenceProject)}
            unsavedQueueEditKeys={Object.keys(edits).filter((key) => edits[key]?.dirty)}
            onQueuedFollowUpSelect={selectEdit}
            onQueuedFollowUpDiscard={clearSelectedEdit}
            {...queuedReferenceHandlers({
              session,
              resource: props.resource,
              references,
              account: host.account,
              items: conversation.queuedFollowUps,
              selected,
              queue,
              clearSelectedEdit,
            })}
            canRestoreQueuedEditToDraft={!draft.attachments.length && !uploading}
            onQueuedFollowUpRestoreDraft={() => {
              const saved = selectedKey ? edits[selectedKey] : undefined;
              if (saved) {
                references?.moveTo(session);
                session.changeDraft({ values: saved.values, attachments: saved.attachments });
                clearSelectedEdit();
              }
            }}
            {...queuedChatGestures(conversation.queuedFollowUps, queue, session.reportError)}
          />
        );
      }}
    </Host>
  );
  return <ReferenceSearchContext.Provider value={references}>{content}</ReferenceSearchContext.Provider>;
};
