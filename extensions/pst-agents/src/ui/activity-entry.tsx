import { useCallback, useEffect, useEffectEvent, useState } from "react";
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
    (cursor) => client.commands["ui.activity.list"]({ agentId, cursor, threadId: queryThread, deferAnswers: true }),
    (data) => data.items,
    queryThread,
  );
  const currentItems = query.data?.threadId === queryThread ? query.items : [];
  const visible = currentItems.filter((item) => !item.isLearning);
  type Page = NonNullable<typeof query.data>;
  type Row = Page["items"][number];
  const [replies, setReplies] = useState<{ page: Page; answers: Map<Row, Row["answer"]>; error?: string }>();
  // Pagination retains the row objects. A fresh query replaces them, so an
  // old reply can never overwrite a newer turn with the same run ID.
  const retained = useEffectEvent((page: Page) => {
    const answers = new Map<Row, Row["answer"]>();
    for (const row of page.items) {
      if (replies?.answers.has(row)) answers.set(row, replies.answers.get(row) ?? null);
    }
    return answers;
  });
  useEffect(() => {
    const page = query.data;
    if (!page || page.threadId !== queryThread) return;
    let active = true;
    const answers = retained(page);
    const pending = page.items.filter((item) => item.answerPending && !answers.has(item));
    async function load(page: Page) {
      try {
        for (let index = 0; index < pending.length; index += 12) {
          const rows = pending.slice(index, index + 12);
          const batch = await client.commands["ui.activity.answers"]({
            agentId,
            ids: rows.map((item) => item.id),
          });
          if (!active) return;
          batch.forEach(({ answer }, position) => {
            answers.set(rows[position], answer);
          });
          setReplies({ page, answers: new Map(answers) });
        }
      } catch (cause) {
        if (active) setReplies({ page, answers, error: String(cause) });
      }
    }
    void load(page);
    return () => {
      active = false;
    };
  }, [query.data, queryThread, client, agentId]);
  const currentReplies = replies?.page === query.data ? replies : undefined;
  const items = visible
    .map((item) => ({
      ...item,
      answer: item.answer ?? replies?.answers.get(item) ?? null,
    }))
    .reverse();
  const [sendTask] = useState(() =>
    createTaskSender((input) => client.commands["ui.activity.submit"]({ agentId, ...input })),
  );
  const [sendReflection] = useState(() =>
    createReflectionSender(async (input) => {
      await client.commands.reflect({ agentId, ...input });
      await client.commands["learning.open"]({ agentId });
    }),
  );
  const loadError = query.error ?? currentReplies?.error;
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
      error={error?.threadId ? loadError : (error?.message ?? loadError)}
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
          void query.refresh();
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
