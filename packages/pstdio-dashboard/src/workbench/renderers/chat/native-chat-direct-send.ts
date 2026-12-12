import type { ChatDraft, ChatRendererSnapshot, ResourceRef } from "@pstdio/sdk/extensions";
import type { ChatInputQuestionResponse } from "@pstdio/ui/chat-ui";
import type { ChatSession } from "../../extension-host/contributions/chat-session";
import { nativeChatInputHandler } from "./native-chat-account-submit";
import type { nativeChatApproval } from "./native-chat-controls";
import type { NativeChatHostServices } from "./native-chat-host";

interface NativeChatSendInput {
  host: NativeChatHostServices;
  session: ChatSession;
  conversation: ChatRendererSnapshot;
  resource?: ResourceRef;
  draft: Pick<ChatDraft, "attachments" | "values">;
  restoreFailedDraft?: boolean;
}

const nativeChatDirectSend = (input: NativeChatSendInput) => {
  const { host, session, conversation, resource } = input;
  const { steer, account } = host;
  const runStartedAt = conversation.streamingStartedAt;
  if (
    !steer ||
    resource?.type !== "session" ||
    !conversation.streaming ||
    runStartedAt === undefined ||
    conversation.queueSteeringUnavailableReason !== null ||
    conversation.queueReadOnly ||
    conversation.readOnly ||
    conversation.draftTag
  )
    return undefined;

  return nativeChatInputHandler({
    account,
    session,
    draft: input.draft,
    restoreFailedDraft: input.restoreFailedDraft,
    run: (action) =>
      session.run(action, undefined, () =>
        steer({
          sessionId: resource.id,
          runStartedAt,
          text: action.text,
          attachments: action.attachments,
        }),
      ),
  });
};

export const nativeChatSendHandlers = (
  input: NativeChatSendInput & { run: ChatSession["run"]; approval?: ReturnType<typeof nativeChatApproval> },
) => {
  const { host, session, draft, run, approval, restoreFailedDraft } = input;
  const submit = nativeChatInputHandler({ account: host.account, session, draft, run, restoreFailedDraft });
  return {
    onSubmitMessage: (text: string, files: string[], response?: ChatInputQuestionResponse) =>
      approval && response && response.callId === approval.prompt.callId
        ? approval.answer(response)
        : submit(text, files, response),
    onSubmitNow: nativeChatDirectSend(input),
  };
};
