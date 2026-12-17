import type { ChatQueuedRequest, ResourceRef } from "@pstdio/sdk/extensions";
import type { ChatSession } from "../../extension-host/contributions/chat-session";
import type { SubmittedDraft } from "../../extension-host/contributions/chat-submission";
import type { ComposerReferences } from "../../shell/resource-links/composer-references";
import { submitWithNativeChatAccount } from "./native-chat-account-submit";
import type { NativeChatHostServices } from "./native-chat-host";
import { findQueuedChatRequest, type NativeQueueMutation, resolveQueuedChatUpdate } from "./native-chat-queue";

// A draft's authorized viewer replacement is the receipt for the newly created session.
const pending = new WeakMap<ChatSession, { text: string; created?: ResourceRef }>();
export const recordCreatedSession = (session: ChatSession, text: string, resource: ResourceRef) => {
  const receipt = pending.get(session);
  if (receipt?.text === text && resource.type === "session" && resource.extensionId === "pstdio")
    receipt.created = resource;
};

const preparing = new WeakSet<ChatSession>();
export const sendWithReferences = async (
  session: ChatSession,
  resource: ResourceRef | undefined,
  references: ComposerReferences | undefined,
  text: string,
  send: (text: string, confirmed?: () => void, submitted?: SubmittedDraft) => Promise<unknown>,
) => {
  // Reserve the session before asynchronous resolution. The runner coalesces
  // duplicate submissions, so a shared receipt cannot prove a second send.
  if (preparing.has(session)) throw new Error("Wait for the current message to finish sending.");
  const draft = { draftText: text, draftEdits: session.draftRevision() };
  if (!references || !resource || !text.includes("#")) return send(text, undefined, draft);
  const submitted = {
    ...draft,
    restorePicks: references.capturePicks(text),
  };
  preparing.add(session);
  try {
    const prepared = await references.prepare(text);
    if (session.getSnapshot().sending) throw new Error("Wait for the current message to finish sending.");
    if (!prepared.targets.length) return await send(text, undefined, submitted);
    const receipt: { text: string; created?: ResourceRef } = { text: prepared.text };
    if (resource.type === "session-draft") pending.set(session, receipt);
    let linked = false;
    const confirmed = () => {
      if (linked) return;
      const target = resource.type === "session" ? resource : receipt.created;
      if (target && (!resource.projectId || resource.projectId === target.projectId)) {
        linked = true;
        references.posted(prepared.targets, target.id);
      }
    };
    const result = await send(prepared.text, confirmed, { ...submitted, onQueueReceipt: confirmed });
    if (result !== false) confirmed();
    return result;
  } finally {
    preparing.delete(session);
    pending.delete(session);
  }
};

interface QueueInput {
  session: ChatSession;
  resource?: ResourceRef;
  references?: ComposerReferences;
  account?: NativeChatHostServices["account"];
  items?: ChatQueuedRequest[];
  selected?: ChatQueuedRequest;
  queue: NativeQueueMutation;
  clearSelectedEdit(): void;
}
export const queuedReferenceHandlers = (input: QueueInput) => {
  const { session, resource, references, account, items, selected, queue, clearSelectedEdit } = input;
  const submit = (operation: "create" | "update") => (id: string, prompt: string) =>
    submitWithNativeChatAccount(account, prompt, () => {
      const captured = selected?.id === id ? selected : findQueuedChatRequest(items, id);
      const item = operation === "update" ? resolveQueuedChatUpdate(items, captured) : captured;
      return sendWithReferences(session, resource, references, prompt, (text) =>
        queue(operation, item, { prompt: text }),
      ).then(clearSelectedEdit);
    });
  return { onQueuedFollowUpUpdate: submit("update"), onQueuedFollowUpCreate: submit("create") };
};
