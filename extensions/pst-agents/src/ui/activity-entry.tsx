import { useCallback, useState } from "react";
import { ActivityView } from "./activity-view";
import { createReflectionSender, createTaskSender } from "./model";
import { entry, type ScreenProps, useDraftGuard, usePages } from "./shared";

export function AgentActivity(props: ScreenProps) {
  const { client, agentId, t } = props;
  const readImage = useCallback(
    (runId: string, fileId: string) => client.commands["ui.activity.image"]({ agentId, runId, fileId }),
    [client, agentId],
  );
  const [files, setFiles] = useState<Record<string, File[]>>({});
  const [uploaded] = useState(() => new WeakMap<File, { fileId: string; name: string }>());
  async function attach(selected: File[]) {
    if (selected.length > 100) throw new Error(t("agents.fileLimit", "Attach up to 100 files per message."));
    const pending = selected.filter((file) => !uploaded.has(file));
    const uploadIds: string[] = [];
    try {
      for (const file of pending) {
        const stage = await client.files.upload({
          scope: { type: "supervisor-draft", id: agentId },
          name: file.name,
          mimeType: file.type || undefined,
          data: await file.arrayBuffer(),
        });
        uploadIds.push(stage.id);
      }
      if (uploadIds.length) {
        const saved = await client.commands["ui.activity.attach"]({ agentId, uploadIds });
        for (const [index, file] of pending.entries()) uploaded.set(file, saved[index]);
      }
    } finally {
      for (const id of uploadIds) await client.files.delete(id).catch(() => undefined);
    }
    return selected.map((file) => uploaded.get(file)!);
  }
  const [error, setError] = useState<{ message: string; threadId?: string }>();
  const [sentId, setSentId] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [queryThread, setQueryThread] = useState<string>();
  const [drafts, setDrafts] = useState<Record<string, string>>({});

  const query = usePages(
    client,
    (cursor) => client.commands["ui.activity.list"]({ agentId, cursor, threadId: queryThread }),
    true,
    queryThread,
  );
  const currentItems = query.data?.threadId === queryThread ? query.items : [];
  const visible = currentItems.filter((item) => !item.isLearning);
  const items = visible.slice().reverse();
  const [sendTask] = useState(() =>
    createTaskSender((input) => client.commands["ui.activity.submit"]({ agentId, ...input }), query.refresh),
  );
  const [sendReflection] = useState(() =>
    createReflectionSender(async (input) => {
      await client.commands.reflect({ agentId, ...input });
      await client.commands["learning.open"]({ agentId });
    }),
  );
  const enabled = query.data?.agent.enabled ?? false;
  useDraftGuard(
    Object.values(drafts).some((value) => !!value.trim()) || Object.values(files).some((list) => list.length > 0),
  );
  const run = async (operation: () => Promise<unknown>, threadId?: string) => {
    setBusy(true);
    setError(undefined);
    try {
      await operation();
    } catch (cause) {
      setError({ message: String(cause), threadId });
    } finally {
      setBusy(false);
    }
  };
  return (
    <ActivityView
      t={t}
      enabled={enabled}
      files={files}
      readImage={readImage}
      onFiles={(list, key = "") => setFiles((current) => ({ ...current, [key]: list }))}
      busy={busy || !query.data}
      refreshing={query.loading}
      error={error?.threadId ? query.error : (error?.message ?? query.error)}
      replyError={error?.threadId ? error : undefined}
      sentId={sentId}
      name={query.data?.agent.name ?? "Supervisor"}
      drafts={drafts}
      queryThread={queryThread}
      loading={query.loading && !query.data}
      items={items}
      upcoming={query.data?.upcoming ?? []}
      end={query.data?.threadId === queryThread ? query.end : undefined}
      onRetry={
        error
          ? undefined
          : () => {
              void query.retry();
            }
      }
      onDraft={(value, draftKey = "") => {
        setDrafts((current) => ({ ...current, [draftKey]: value }));
      }}
      onSubmit={(prompt, threadId) => {
        if (!enabled || busy) return;
        const draftKey = threadId ?? "";
        void run(async () => {
          const attachments = await attach(files[draftKey] ?? []);
          const task = prompt || t("agents.filesOnly", "Files attached.");
          const result = await sendTask(task, enabled, threadId, attachments);
          if (!result) return;
          if (!result.requestId) {
            setError({
              threadId,
              message: result.reason ?? t("agents.taskUnaccepted", "Review the task or retry. Your draft is kept."),
            });
            return;
          }
          setFiles((current) => ({ ...current, [draftKey]: [] }));
          setDrafts((current) => {
            if (current[draftKey]?.trim() !== prompt.trim()) return current;
            const remaining = { ...current };
            delete remaining[draftKey];
            return remaining;
          });

          setSentId(result.id);
        }, threadId);
      }}
      onCancelUpcoming={({ id, dueAt }) => {
        void run(async () => {
          await client.commands["ui.activity.cancel"]({ agentId, routineId: id, dueAt });
          await query.refresh();
        });
      }}
      onThread={setQueryThread}
      onToggle={(enabled) => {
        void run(async () => {
          if (!query.data) return;
          await client.commands["state.set-enabled"]({ agentId, expectedRevision: query.data.stateRevision, enabled });
          await query.refresh();
        });
      }}
      onAction={(actionId, itemId) => {
        void run(() =>
          actionId === "reflect" ? sendReflection(itemId) : client.commands["ui.activity.open"]({ agentId, itemId }),
        );
      }}
    />
  );
}
export default entry(AgentActivity);
