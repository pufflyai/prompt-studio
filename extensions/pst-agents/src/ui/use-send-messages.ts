import { useState } from "react";
import { wakeRunId } from "../storage";
import { errorMessage, isUndelivered, type PendingMessage } from "./model";
import { type ScreenProps, useDraftGuard } from "./shared";

interface SendMessagesOptions extends Pick<ScreenProps, "client" | "t"> {
  agentId: string;
  enabled: boolean;
  /** Messages Activity has loaded. A pending copy leaves once its saved message is here. */
  saved: { id: string; status: string }[];
  refresh(): Promise<void>;
}

/** Drafts, and messages that show in Activity while they are still being sent. Drafts for new threads use an empty key. */
export function useSendMessages({ client, agentId, t, enabled, saved, refresh }: SendMessagesOptions) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File[]>>({});
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [sending, setSending] = useState(0);
  const [sentKey, setSentKey] = useState<string>();
  const [uploaded] = useState(() => new WeakMap<File, { fileId: string; name: string }>());
  const [queues] = useState(() => new Map<string, Promise<void>>());
  const [editing, setEditing] = useState<string>();
  useDraftGuard(
    sending > 0 ||
      pending.some((message) => message.error) ||
      Object.values(drafts).some((value) => !!value.trim()) ||
      Object.values(files).some((list) => list.length > 0),
  );
  const delivered = (message: PendingMessage) =>
    saved.some((item) => item.id === message.id && !isUndelivered(item.status));
  if (pending.some(delivered)) setPending(pending.filter((message) => !delivered(message)));

  async function attach(selected: File[]) {
    if (selected.length > 100) throw new Error(t("agents.fileLimit", "Attach up to 100 files per message."));
    const missing = selected.filter((file) => !uploaded.has(file));
    const uploadIds: string[] = [];
    try {
      for (const file of missing) {
        const stage = await client.files.upload({
          scope: { type: "supervisor-draft", id: agentId },
          name: file.name,
          mimeType: file.type || undefined,
          data: await file.arrayBuffer(),
        });
        uploadIds.push(stage.id);
      }
      if (uploadIds.length) {
        const stored = await client.commands["ui.activity.attach"]({ agentId, uploadIds });
        for (const [index, file] of missing.entries()) uploaded.set(file, stored[index]);
      }
    } finally {
      for (const id of uploadIds) await client.files.delete(id).catch(() => undefined);
    }
    return selected.map((file) => uploaded.get(file)!);
  }

  /** An edited message is a new request. Allow that only once Activity confirms that the first one left no run. */
  async function confirmUnsent(failed: PendingMessage) {
    const found = await client.commands["ui.activity.list"]({ agentId, ids: [failed.id], deferAnswers: true }).catch(
      () => undefined,
    );
    if (!found || found.items.some((item) => item.id === failed.id)) return;
    setPending((current) => current.map((item) => (item === failed ? { ...item, uncertain: false } : item)));
  }

  async function deliver(message: PendingMessage) {
    const { key, requestKey, threadId, prompt } = message;
    let refused = false;
    let submitted = false;
    let { id } = message;
    try {
      id = await wakeRunId(agentId, requestKey);
      setPending((current) => current.map((item) => (item.key === key ? { ...item, id } : item)));
      const attachments = await attach(message.files);
      submitted = true;
      const result = await client.commands["ui.activity.submit"]({
        agentId,
        key: requestKey,
        prompt,
        threadId,
        ...(attachments.length ? { attachments } : {}),
      });
      refused = result.status === "refused";
      if (!result.requestId)
        throw new Error(result.reason ?? t("agents.sendRefused", "Supervisor did not accept this message."));
      void refresh();
    } catch (cause) {
      const uncertain = !refused && (submitted || message.uncertain);
      const failed = { ...message, id, refused, uncertain, error: errorMessage(cause) };
      setPending((current) =>
        [...current.filter((item) => item.key !== key), failed].sort((a, b) => a.createdAt - b.createdAt),
      );
      // A lost response can hide an accepted message. Reload to find out.
      void refresh();
      if (uncertain) void confirmUnsent(failed);
    } finally {
      setSending((count) => count - 1);
    }
  }

  function enqueue(message: PendingMessage) {
    const queue = message.threadId ?? "";
    setSending((count) => count + 1);
    // Messages in one thread arrive in the order they were written.
    queues.set(
      queue,
      (queues.get(queue) ?? Promise.resolve()).then(() => deliver(message)),
    );
  }

  function send(draft: string, threadId?: string) {
    if (!enabled) return;
    const field = threadId ?? "";
    const key = crypto.randomUUID();
    const prompt = draft || t("agents.filesOnly", "Files attached.");
    const message = {
      key,
      requestKey: key,
      id: key,
      threadId,
      draft,
      prompt,
      files: files[field] ?? [],
      createdAt: Date.now(),
    };
    setPending((current) => [...current, message]);
    setSentKey(key);
    setDrafts((current) => ({ ...current, [field]: "" }));
    setFiles((current) => ({ ...current, [field]: [] }));
    enqueue(message);
  }

  function retry(key: string) {
    const failed = pending.find((message) => message.key === key);
    if (!enabled || !failed?.error) return;
    const renewed = failed.refused ? { requestKey: crypto.randomUUID(), id: key } : {};
    const message = { ...failed, ...renewed, error: undefined, refused: undefined };
    setPending((current) => current.map((item) => (item.key === key ? message : item)));
    enqueue(message);
  }

  function edit(key: string) {
    const message = pending.find((item) => item.key === key);
    if (!message?.error) return;
    const field = message.threadId ?? "";
    setPending((current) => current.filter((item) => item.key !== key));
    setEditing(field);
    setDrafts((current) => ({
      ...current,
      [field]: [message.draft, current[field]].filter((text) => text?.trim()).join("\n\n"),
    }));
    setFiles((current) => ({ ...current, [field]: [...message.files, ...(current[field] ?? [])] }));
  }

  return {
    drafts,
    files,
    pending,
    sentKey,
    send,
    retry,
    edit,
    editing,
    setDraft: (value: string, key = "") => {
      setEditing(undefined);
      setDrafts((current) => ({ ...current, [key]: value }));
    },
    setFiles: (list: File[], key = "") => setFiles((current) => ({ ...current, [key]: list })),
  };
}
