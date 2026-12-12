import type { ChatDraft, ChatRendererAction } from "@pstdio/sdk/extensions";
import type { ChatInputQuestionResponse } from "@pstdio/ui/chat-ui";
import { returnFailedChatInput } from "../../extension-host/contributions/chat-failed-submission";
import type { ChatSession } from "../../extension-host/contributions/chat-session";
import { handoffNativeChatInput } from "./native-chat-action";
import type { NativeChatHostServices } from "./native-chat-host";

/** All composer sends, including queue edits, share the trusted account channel. */
export const submitWithNativeChatAccount = async (
  account: NativeChatHostServices["account"],
  text: string | undefined,
  send: () => Promise<unknown>,
) => {
  if (account?.progress) throw new Error("Finish or cancel harness authentication before sending a message.");
  if (text !== undefined && account?.isCommand(text)) {
    await account.submit(text);
    return;
  }
  account?.assertReady();
  await send();
};

export const nativeChatInputHandler =
  (input: {
    account: NativeChatHostServices["account"];
    session: ChatSession;
    run: (action: Extract<ChatRendererAction, { type: "submit" }>) => Promise<unknown>;
    draft: Pick<ChatDraft, "attachments" | "values">;
    restoreFailedDraft?: boolean;
  }) =>
  async (text: string, _files: string[], questionResponse?: ChatInputQuestionResponse) => {
    const restoreFailedDraft = input.restoreFailedDraft && !questionResponse;
    const send = () =>
      input.run({
        type: "submit",
        text,
        attachments: questionResponse ? [] : input.draft.attachments,
        values: input.draft.values,
        questionResponse,
      });
    try {
      await submitWithNativeChatAccount(input.account, questionResponse ? undefined : text, () =>
        restoreFailedDraft ? send() : handoffNativeChatInput(input.session, send),
      );
    } catch (error) {
      // A failure before the action reaches the session owner also needs to return its input.
      if (restoreFailedDraft) {
        const current = input.session.getSnapshot().draft;
        const returned = returnFailedChatInput(current, { text, attachments: input.draft.attachments });
        if (returned !== current) input.session.changeDraft(returned);
      }
      throw error;
    }
  };
