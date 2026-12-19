import type { ChatDraft, ChatRendererSnapshot } from "@pstdio/sdk/extensions";
import type { SessionMessage } from "@pstdio/ui/chat-ui";
import { chatRendererSnapshotSchema } from "pstdio-api-contracts";
import type { ChatPendingSubmission, createChatSubmissionPresentation } from "./chat-pending-submission";

export const initialChatState = (initial?: ChatRendererSnapshot) => ({
  conversation: {
    ...chatRendererSnapshotSchema.parse(initial ?? {}),
    ...(initial?.decisions && !initial.decision ? { decision: initial.decisions[0] ?? null } : {}),
  },
  draft: { text: "", attachments: [], values: { ...initial?.values } } as ChatDraft,
  messages: (initial?.messages ?? []) as SessionMessage[],
  historyMessages: (initial?.messages ?? []) as SessionMessage[],
  queuedFollowUps: initial?.queuedFollowUps ?? [],
  pending: undefined as ChatPendingSubmission[] | undefined,
  loading: false,
  initializing: true,
  sending: false,
  error: undefined as string | undefined,
  canRefreshError: false,
});

const chatViewState = ({ draft, ...state }: ReturnType<typeof initialChatState>) => ({
  ...state,
  draft: { values: draft.values, attachments: draft.attachments },
});

export const projectChatState = (
  state: ReturnType<typeof initialChatState>,
  update: Partial<ReturnType<typeof initialChatState>>,
  present: ReturnType<typeof createChatSubmissionPresentation>,
) => {
  const next = { ...state, ...(Object.hasOwn(update, "error") ? { canRefreshError: false } : {}), ...update };
  const unchanged =
    next.conversation.messages === state.conversation.messages &&
    next.conversation.queuedFollowUps === state.conversation.queuedFollowUps &&
    next.conversation.streaming === state.conversation.streaming &&
    next.pending === state.pending;
  if (unchanged) return next;
  const { messages = [], queuedFollowUps, streaming } = next.conversation;
  return { ...next, ...present(messages, next.pending, queuedFollowUps, Boolean(streaming)) };
};

type ChatState = ReturnType<typeof initialChatState>;

export const sameChatView = (previous: ChatState, next: ChatState) =>
  previous === next ||
  (previous.draft.values === next.draft.values &&
    previous.draft.attachments === next.draft.attachments &&
    Object.keys(next).every(
      (key) => key === "draft" || previous[key as keyof ChatState] === next[key as keyof ChatState],
    ));

const createChatViewReader = (read: () => ChatState) => {
  let previous: ChatState | undefined;
  let view: ReturnType<typeof chatViewState>;
  return () => {
    const next = read();
    if (!previous || !sameChatView(previous, next)) view = chatViewState(next);
    previous = next;
    return view;
  };
};

export const createChatViewReaders = (
  read: () => ReturnType<typeof initialChatState>,
  subscribe: (listener: () => void) => () => void,
  skills?: ReturnType<typeof import("./chat-local-drafts").createLocalChatDraft>["skills"],
) => ({
  getSnapshot: read,
  getViewSnapshot: createChatViewReader(read),
  draftText: { ...skills, subscribe, getSnapshot: () => read().draft.text },
});
