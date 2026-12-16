import type { ChatDraft, ChatRendererSnapshot, ResourceRef } from "@pstdio/sdk/extensions";
import type { ChatInputQuestionResponse } from "@pstdio/ui/chat-ui";
import type { ChatSession } from "../../extension-host/contributions/chat-session";
import type { ComposerReferences } from "../../shell/resource-links/composer-references";
import { sendWithReferences } from "./chat-references";
import { nativeChatInputHandler } from "./native-chat-account-submit";
import type { nativeChatApproval } from "./native-chat-controls";
import type { NativeChatHostServices } from "./native-chat-host";

interface NativeChatSendInput {
  references?: ComposerReferences;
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
    run: async (action) => {
      let accepted = false;
      return sendWithReferences(session, resource, input.references, action.text, async (text) => {
        await session.run(
          { ...action, text },
          undefined,
          async () => {
            const result = await steer({
              sessionId: resource.id,
              runStartedAt,
              text,
              attachments: action.attachments,
            });
            accepted = result.status === "accepted";
            return result;
          },
          action.text,
        );
        return accepted;
      });
    },
  });
};

export const nativeChatSendHandlers = (
  input: NativeChatSendInput & { run: ChatSession["run"]; approval?: ReturnType<typeof nativeChatApproval> },
) => {
  const { host, session, draft, run, approval, restoreFailedDraft } = input;
  const submit = nativeChatInputHandler({
    account: host.account,
    session,
    draft,
    run: (action) =>
      action.questionResponse
        ? run(action)
        : sendWithReferences(session, input.resource, input.references, action.text, (text) =>
            run({ ...action, text }, undefined, undefined, action.text),
          ),
    restoreFailedDraft,
  });
  return {
    onSubmitMessage: (text: string, files: string[], response?: ChatInputQuestionResponse) =>
      approval && response && response.callId === approval.prompt.callId
        ? approval.answer(response)
        : submit(text, files, response),
    onSubmitNow: nativeChatDirectSend(input),
  };
};
