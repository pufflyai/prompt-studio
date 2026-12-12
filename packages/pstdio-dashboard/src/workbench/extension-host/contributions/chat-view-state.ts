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
    next.pending === state.pending;
  return unchanged
    ? next
    : { ...next, ...present(next.conversation.messages ?? [], next.pending, next.conversation.queuedFollowUps) };
};

const createChatViewReader = (read: () => ReturnType<typeof initialChatState>) => {
  let previous: ReturnType<typeof initialChatState> | undefined;
  let view: ReturnType<typeof chatViewState>;
  return () => {
    const next = read();
    if (previous !== next) {
      // Only the composer observes text. Model, attachment and transcript changes still update the chat view.
      if (
        !previous ||
        next.draft.values !== previous.draft.values ||
        next.draft.attachments !== previous.draft.attachments ||
        Object.keys(next).some(
          (key) => key !== "draft" && next[key as keyof typeof next] !== previous?.[key as keyof typeof next],
        )
      ) {
        view = chatViewState(next);
      }
      previous = next;
    }
    return view;
  };
};

export const createChatViewReaders = (
  read: () => ReturnType<typeof initialChatState>,
  subscribe: (listener: () => void) => () => void,
) => ({
  getSnapshot: read,
  getViewSnapshot: createChatViewReader(read),
  draftText: { subscribe, getSnapshot: () => read().draft.text },
});
