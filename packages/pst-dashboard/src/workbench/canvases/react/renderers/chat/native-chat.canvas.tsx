import { Box, Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { SessionMessage } from "@pstdio/sdk/extensions";
import { AlertMessage, EmptyState } from "@pstdio/ui";
import { ChatPanel } from "@pstdio/ui/chat-ui";
import { useState } from "react";
import { createChatSession } from "../../../../extension-host/contributions/chat-session";
import type { NativeChatHostProps } from "../../../../renderers/chat/native-chat-host";
import { NativeChatView } from "../../../../renderers/chat/native-chat-view";

export default { title: "Product/Workbench/Renderers/Native chat", fullscreen: true };
const composer = {
  emptyStateTitle: "No messages yet",
  emptyStateDescription: "Send a message to start this session.",
  chatInputPlaceholder: "Reply to the agent...",
};
export const FirstOpen = () => <ChatPanel {...composer} messages={[]} chatInputDefaultValue="Unsent draft" />;
export const DelayedTranscript = () => (
  <ChatPanel {...composer} messages={[]} loading chatInputDefaultValue="Typing while history loads" />
);
export const Streaming = () => {
  const [streaming, setStreaming] = useState(true);
  const [messages, setMessages] = useState<SessionMessage[]>([
    { id: "assistant", role: "assistant", parts: [{ type: "text", text: "Working on your request." }] },
  ]);
  return (
    <ChatPanel
      {...composer}
      streaming={streaming}
      messages={messages}
      onInterrupt={() => setStreaming(false)}
      onSubmitMessage={(text) => {
        setMessages((current) => [
          ...current,
          { id: String(current.length), role: "user", parts: [{ type: "text", text }] },
        ]);
        setStreaming(true);
      }}
    />
  );
};
export const QueueHintWithKey = {
  name: "Queue hint with key",
  description: "Type to replace the Enter key hint. Clear the draft to see it again.",
  render: () => (
    <ChatPanel
      {...composer}
      messages={[]}
      streaming
      queuedFollowUps={[{ id: "queued", prompt: "Show me the results.", position: 1 }]}
    />
  ),
};
export const OtherDevice = () => (
  <ChatPanel
    {...composer}
    submitDisabled
    readOnlyQueue
    messages={[{ id: "history", role: "assistant", parts: [{ type: "text", text: "History from another device." }] }]}
  />
);

// Hold the local acknowledgement so the next draft can be edited before the send settles.
export const PendingSend = {
  description: "Send a message and start the next draft while Send is disabled. Accept or reject the first send.",
  render: function PendingSendPreview() {
    const [{ session, acknowledgement }] = useState(() => {
      const acknowledgement = Promise.withResolvers<unknown>();
      const session = createChatSession({ query: async () => ({}), action: () => acknowledgement.promise });
      return { session, acknowledgement };
    });
    return (
      <Stack h="100vh" p="sm">
        <HStack>
          <Button onClick={() => acknowledgement.resolve({})}>Accept send</Button>
          <Button onClick={() => acknowledgement.reject(new Error("Could not send the message"))}>Reject send</Button>
        </HStack>
        <Box flex="1" minH="0">
          <NativeChatView
            session={session}
            resource={{ type: "session", id: "pending-send" }}
            conversationKey="pending-send"
            action={undefined}
          />
        </Box>
      </Stack>
    );
  },
};

export const PendingAttachment = {
  description: "Paste an image or a long snippet, then keep typing while the attachment uploads.",
  render: function PendingAttachmentPreview() {
    const [{ session, upload }] = useState(() => {
      const upload = Promise.withResolvers<void>();
      const session = createChatSession({
        query: async () => ({}),
        action: async (action) => {
          if (action.type !== "upload") return {};
          await upload.promise;
          return { attachment: { id: action.name, name: action.name, mediaType: action.mediaType } };
        },
      });
      return { session, upload };
    });
    return (
      <Stack h="full">
        <Box>
          <Button onClick={() => upload.resolve()}>Finish upload</Button>
        </Box>
        <Box flex="1" minH="0">
          <NativeChatView session={session} conversationKey="pending-attachment" action={undefined} />
        </Box>
      </Stack>
    );
  },
};

// Synthetic trusted-host states; no account or session service is contacted by these frames.
type AccountPreviewState =
  | "signed-out"
  | "checking"
  | "checking-question"
  | "checking-approval"
  | "error"
  | "history"
  | "fork"
  | "fork-failure"
  | "read-only";
const savedQuestion: SessionMessage = {
  id: "saved-question",
  role: "assistant",
  parts: [
    {
      type: "tool",
      tool: "question",
      actionType: "execute",
      status: "completed",
      state: {
        status: "completed",
        input: {
          tool: "question",
          questions: [{ question: "Which language?", options: ["TypeScript", "Python"], required: true }],
        },
      },
    },
  ],
};
const PreviewAccountSetup = ({ state }: { state: AccountPreviewState }) => {
  if (state === "error")
    return (
      <AlertMessage
        role="alert"
        status="error"
        title="Could not check harness authentication."
        endElement={<Button>Retry</Button>}
      />
    );
  return (
    <EmptyState
      title="Sign in to Claude Code"
      description="Sign in to send messages. You can also use /login in the chat."
    >
      <Button>Sign in</Button>
    </EmptyState>
  );
};
const NativeAccountPreview = (props: { state: AccountPreviewState }) => {
  const [forkedId, setForkedId] = useState("");
  const forkable = props.state === "fork" || props.state === "fork-failure" || props.state === "read-only";
  const awaitingApproval = props.state === "checking-approval";
  const authenticatingQuestion = props.state === "checking-question" || awaitingApproval;
  const checking = props.state === "checking" || authenticatingQuestion;
  const messages: SessionMessage[] = [];
  if (authenticatingQuestion) messages.push(savedQuestion);
  if (props.state === "history" || forkable)
    messages.push({
      id: "completed-reply",
      role: "assistant",
      parts: [{ type: "text", text: "Earlier completed reply" }],
    });
  const [session] = useState(() =>
    createChatSession({
      initial: {
        messages,
        approval: awaitingApproval
          ? { id: "pending", title: "Open the project folder?", choices: [{ id: "allow", label: "Allow" }] }
          : undefined,
        queuedFollowUps: authenticatingQuestion ? [{ id: "queued-draft", prompt: "Queued follow-up" }] : undefined,
        readOnly: props.state === "read-only",
        fork: forkable ? { disabledReason: null } : undefined,
      },
      query: async () => ({}),
      action: async (action) => {
        if (action.type === "fork") {
          if (props.state === "fork-failure") throw new Error("This harness does not support forking conversations.");
          setForkedId(action.messageId);
        }
        return {};
      },
    }),
  );
  const Host = ({ children }: NativeChatHostProps) => {
    const [signingIn, setSigningIn] = useState(authenticatingQuestion);
    return children({
      account: {
        blocked: !forkable && !authenticatingQuestion,
        commands: [],
        assertReady() {},
        isCommand: () => false,
        submit: () => undefined,
        progress: signingIn ? (
          <>
            <Text>Finishing sign-in…</Text>
            <Button size="xs" onClick={() => setSigningIn(false)}>
              Finish sign-in
            </Button>
          </>
        ) : null,
        notice: null,
        setup: forkable || checking ? undefined : <PreviewAccountSetup state={props.state} />,
      },
    });
  };
  return (
    <>
      <NativeChatView session={session} conversationKey={props.state} action={undefined} Host={Host} />
      <Text data-testid="forked-message">{forkedId}</Text>
    </>
  );
};
export const SignInRequired = () => <NativeAccountPreview state="signed-out" />;
export const AuthenticationChecking = () => <NativeAccountPreview state="checking" />;
export const QuestionWhileAuthenticationLoads = {
  description:
    "The draft and question choices stay editable. Send answer and Skip are disabled until the harness is ready.",
  render: () => <NativeAccountPreview state="checking-question" />,
};
export const ApprovalWhileAuthenticationLoads = () => <NativeAccountPreview state="checking-approval" />;
export const AuthenticationFailure = () => <NativeAccountPreview state="error" />;
export const SignedOutHistory = () => <NativeAccountPreview state="history" />;
export const ForkableReply = () => <NativeAccountPreview state="fork" />;
export const ForkFailure = () => <NativeAccountPreview state="fork-failure" />;
export const ReadOnlyFork = () => <NativeAccountPreview state="read-only" />;

export const ConversationFailure = () => {
  const [session] = useState(() => {
    let attempts = 0;
    return createChatSession({
      initial: {
        messages: [{ id: "saved", role: "assistant", parts: [{ type: "text", text: "Earlier saved reply." }] }],
        readOnly: true,
        approval: {
          id: "pending",
          title: "Open the project folder?",
          choices: [{ id: "allow", label: "Allow" }],
        },
      },
      query: async () => {
        if (attempts++ === 0) throw new Error("The conversation connection was lost. Retry to reconnect.");
        return { readOnly: false, approval: null };
      },
      action: async () => ({}),
    });
  });
  return <NativeChatView session={session} conversationKey="connection-failure" action={undefined} />;
};

export const ReopenSession = () => {
  const [open, setOpen] = useState(true);
  const [selected, setSelected] = useState(true);
  const [panelVisible, setPanelVisible] = useState(true);
  const [session] = useState(() =>
    createChatSession({
      initial: {
        messages: Array.from(
          { length: 24 },
          (_, index): SessionMessage => ({
            id: `reply-${index + 1}`,
            role: "assistant",
            parts: [
              { type: "text", text: `Response ${index + 1}. ${"The workspace review is ready to read. ".repeat(8)}` },
            ],
          }),
        ),
      },
      query: async () => ({}),
      action: async () => ({}),
    }),
  );
  return (
    <Stack h="100vh" p="sm">
      <HStack>
        <Button disabled={!panelVisible} onClick={() => setOpen((current) => !current)}>
          {open ? "Close session" : "Reopen session"}
        </Button>
        <Button disabled={!open} onClick={() => setPanelVisible((current) => !current)}>
          {panelVisible ? "Hide panel" : "Show panel"}
        </Button>
        <Button disabled={!open || !panelVisible} onClick={() => setSelected((current) => !current)}>
          {selected ? "Select another session" : "Return to session"}
        </Button>
      </HStack>
      <Box flex="1" minH="0" display={open && panelVisible && selected ? "block" : "none"}>
        <NativeChatView
          session={session}
          conversationKey="reopen-session"
          action={undefined}
          placementOpen={open}
          placementSelected={selected}
          visible={open && panelVisible && selected}
        />
      </Box>
    </Stack>
  );
};
