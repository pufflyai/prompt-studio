import { useState } from "react";
import { wakeRunId } from "../storage";
import { createTaskSender, errorMessage, type PendingMessage } from "./model";
import { type ScreenProps, useDraftGuard } from "./shared";

interface SendMessagesOptions extends Pick<ScreenProps, "client" | "t"> {
  agentId: string;
  enabled: boolean;
  /** Messages Activity has loaded. A pending copy leaves once its saved message is here. */
  saved: { id: string }[];
  refresh(): Promise<void>;
}

/** Drafts, and messages that show in Activity while they are still being sent. Drafts for new threads use an empty key. */
export function useSendMessages({ client, agentId, t, enabled, saved, refresh }: SendMessagesOptions) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<Record<string, File[]>>({});
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const [sending, setSending] = useState(0);
  const [sentId, setSentId] = useState<string>();
  const [error, setError] = useState<{ message: string; threadId?: string }>();
  const [uploaded] = useState(() => new WeakMap<File, { fileId: string; name: string }>());
  const [queues] = useState(() => new Map<string, Promise<void>>());
  const [sendTask] = useState(() =>
    createTaskSender((input) => client.commands["ui.activity.submit"]({ agentId, ...input }), refresh),
  );
  useDraftGuard(
    sending > 0 ||
      Object.values(drafts).some((value) => !!value.trim()) ||
      Object.values(files).some((list) => list.length > 0),
  );
  if (pending.some(({ id }) => saved.some((item) => item.id === id)))
    setPending(pending.filter(({ id }) => !saved.some((item) => item.id === id)));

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

  async function deliver(message: PendingMessage, draft: string) {
    const { threadId } = message;
    let id = message.id;
    try {
      const attachments = await attach(message.files);
      const result = await sendTask(message.prompt, true, threadId, attachments, async (key) => {
        const previous = id;
        id = await wakeRunId(agentId, key);
        setPending((current) => current.map((item) => (item.id === previous ? { ...item, id } : item)));
        setSentId((current) => (current === previous ? id : current));
      });
      if (result?.requestId) return;
      throw new Error(result?.reason ?? t("agents.taskUnaccepted", "Review the task or retry. Your draft is kept."));
    } catch (cause) {
      const key = threadId ?? "";
      setPending((current) => current.filter((item) => item.id !== id));
      // Return the message to its field, above anything typed since.
      setDrafts((current) => ({
        ...current,
        [key]: [draft, current[key]].filter((text) => text?.trim()).join("\n\n"),
      }));
      setFiles((current) => ({ ...current, [key]: [...message.files, ...(current[key] ?? [])] }));
      setError({ message: errorMessage(cause), threadId });
      // A lost response can hide an accepted message. Reload to show it.
      void refresh();
    } finally {
      setSending((count) => count - 1);
    }
  }

  function send(draft: string, threadId?: string) {
    if (!enabled) return;
    const key = threadId ?? "";
    const message = {
      id: crypto.randomUUID(),
      threadId,
      prompt: draft || t("agents.filesOnly", "Files attached."),
      files: files[key] ?? [],
      createdAt: Date.now(),
    };
    setError(undefined);
    setPending((current) => [...current, message]);
    setSentId(message.id);
    setSending((count) => count + 1);
    setDrafts((current) => ({ ...current, [key]: "" }));
    setFiles((current) => ({ ...current, [key]: [] }));
    // Messages in one thread arrive in the order they were written.
    queues.set(
      key,
      (queues.get(key) ?? Promise.resolve()).then(() => deliver(message, draft)),
    );
  }

  return {
    drafts,
    files,
    pending,
    sentId,
    error,
    send,
    setDraft: (value: string, key = "") => setDrafts((current) => ({ ...current, [key]: value })),
    setFiles: (list: File[], key = "") => setFiles((current) => ({ ...current, [key]: list })),
  };
}
