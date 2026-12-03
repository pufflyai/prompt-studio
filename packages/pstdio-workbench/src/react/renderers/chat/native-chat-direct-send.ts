import { PstdioConnectionError } from "@pstdio/sdk/client";
import type { ChatDraft, ChatRendererSnapshot, ResourceRef } from "@pstdio/sdk/extensions";
import type { ChatInputQuestionResponse } from "@pstdio/ui/chat-ui";
import type { ChatSession } from "../../../extensions/contributions/chat-session";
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
      session.run(
        action,
        async () => {
          const result = await steer({
            sessionId: resource.id,
            runStartedAt,
            text: action.text,
            attachments: action.attachments,
          });
          if (result.status === "rejected") throw new Error(result.message);
          // Use the ordinary submission recovery path when native admission is unconfirmed.
          if (result.status === "uncertain") throw new PstdioConnectionError(result);
          return {};
        },
        "direct",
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
