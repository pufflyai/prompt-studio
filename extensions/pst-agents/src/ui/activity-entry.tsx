// Chat UI loads language grammars that expect Prism on the webview global.
import "prismjs";
import { useCallback, useEffect, useState } from "react";
import type { MessagePart } from "./activity-message";
import { ActivityView } from "./activity-view";
import { createReplyLoader, createTaskSender, errorMessage, mergeActivity } from "./model";
import { ErrorMessage, entry, LoadingIndicator, type ScreenProps, useDraftGuard, usePages } from "./shared";
import { restorableIds, restoredActivity, useActivityLinks, useLoadThroughReply } from "./use-activity-links";

function useLinkedSessions(client: ScreenProps["client"], agentId: string, queryThread?: string) {
  type LinkedPage = Awaited<ReturnType<(typeof client.commands)["ui.activity.sessions"]>>;
  const linked: ReturnType<typeof usePages<LinkedPage>> = usePages<LinkedPage>(
    client,
    async (cursor, ids) => {
      const page = await client.commands["ui.activity.sessions"]({ agentId, cursor, ids, threadId: queryThread });
      const previous = linked.snapshot().data;
      if (previous?.threadId !== queryThread) return page;
      return {
        ...page,
        items: page.items.map((row) => {
          if (!row.unavailable) return row;
          const saved = previous?.items.find((item) => item.id === row.id);
          return saved ? { ...row, turns: saved.turns } : row;
        }),
      };
    },
    "sessions",
    queryThread,
  );
  return linked;
}

function useActivityReaders(client: ScreenProps["client"], agentId: string) {
  const readImage = useCallback(
    (runId: string, fileId: string) => client.commands["ui.activity.image"]({ agentId, runId, fileId }),
    [client, agentId],
  );
  const readMessage = async (id: string, part: MessagePart) =>
    (await client.commands["ui.activity.message"]({ agentId, id, part })).text;
  return { readImage, readMessage };
}

type ActivityPage = Awaited<ReturnType<ScreenProps["client"]["commands"]["ui.activity.list"]>>;
type Row = ActivityPage["items"][number];
type Reply = Pick<Row, "answer" | "opening">;

/** Replies load after the messages they answer. */
function useReplies(client: ScreenProps["client"], agentId: string, page?: ActivityPage, queryThread?: string) {
  const [replies, setReplies] = useState<{
    page: ActivityPage;
    answers: Map<Row, Reply>;
    /** The last reply of each message. It stays in place while a refresh reads the reply again. */
    known: Map<string, Reply>;
    error?: string;
  }>();
  const [loadReplies] = useState(() =>
    createReplyLoader<Row, Reply>(async (ids) =>
      (await client.commands["ui.activity.answers"]({ agentId, ids })).map((row) => ({
        answer: { answer: row.answer, opening: row.opening },
      })),
    ),
  );
  useEffect(() => {
    if (!page || page.threadId !== queryThread) return;
    let active = true;
    const rows = page.items.filter((item) => item.answerPending);
    const answers = new Map<Row, Reply>();
    let error: string | undefined;
    let scheduled = false;
    const publish = () => {
      if (scheduled || !active) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        if (!active) return;
        setReplies((current) => {
          const known = new Map(current?.known);
          for (const item of page.items) {
            const reply = item.answerPending ? answers.get(item) : item;
            if (reply) known.set(item.id, { answer: reply.answer, opening: reply.opening });
          }
          return { page, answers: new Map(answers), known, error };
        });
      });
    };
    publish();
    loadReplies(rows).forEach((request, index) => {
      void request
        .then(
          (answer) => {
            answers.set(rows[index], answer);
          },
          (cause) => {
            error = errorMessage(cause);
          },
        )
        .then(publish);
    });
    return () => {
      active = false;
    };
  }, [page, queryThread, loadReplies]);
  const withReply = (item: Row) => {
    const reply = replies?.answers.get(item) ?? (item.answerPending ? replies?.known.get(item.id) : undefined);
    return { ...item, opening: item.opening ?? reply?.opening, answer: item.answer ?? reply?.answer ?? null };
  };
  return { withReply, error: replies?.page === page ? replies?.error : undefined };
}

export function AgentActivity(props: ScreenProps) {
  const { client, agentId, t, pageParams = {} } = props;
  const { readImage, readMessage } = useActivityReaders(client, agentId);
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
  // Back from a followed link restores the thread and message it was followed from.
  const [restored] = useState(() => restoredActivity(pageParams));
  const [queryThread, setQueryThread] = useState<string | undefined>(restored.thread);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const linkHandler = useActivityLinks(client, queryThread, (message) =>
    setError({ message: t("agents.linkFailed", "Could not open link: {{message}}", { message }) }),
  );

  const query = usePages(
    client,
    (cursor, ids) =>
      client.commands["ui.activity.list"]({ agentId, cursor, ids, threadId: queryThread, deferAnswers: true }),
    (data) => data.items,
    queryThread,
  );
  const linked = useLinkedSessions(client, agentId, queryThread);
  const sessions = linked.data?.threadId === queryThread ? linked.items : [];
  const currentItems = query.data?.threadId === queryThread ? query.items : [];
  const stopSeeking = useLoadThroughReply(restored.reply, {
    ids: restorableIds(query.data, queryThread),
    hasMore: query.hasMore,
    failed: !!query.error,
    loadMore: query.loadMore,
  });
  const visible = currentItems.filter((item) => !item.isLearning);
  const replies = useReplies(client, agentId, query.data, queryThread);
  const items = mergeActivity(visible.map(replies.withReply), sessions);
  const [sendTask] = useState(() =>
    createTaskSender((input) => client.commands["ui.activity.submit"]({ agentId, ...input }), query.invalidate),
  );
  const linkedError =
    linked.error ??
    (sessions.some((session) => session.unavailable)
      ? t("agents.unavailableHistory", "Some session messages could not be loaded.")
      : undefined);
  const failure = [
    { error: error?.threadId ? undefined : error?.message, retry: undefined },
    { error: query.error, retry: query.retry },
    { error: linkedError, retry: linked.retry },
    { error: replies.error, retry: query.retry },
  ].find((entry) => entry.error);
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
      setError({ message: errorMessage(cause), threadId });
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
      readMessage={readMessage}
      linkHandler={linkHandler}
      onFiles={(list, key = "") => setFiles((current) => ({ ...current, [key]: list }))}
      busy={busy || !query.data}
      refreshing={query.loading}
      error={failure?.error}
      replyError={error?.threadId ? error : undefined}
      sentId={sentId}
      name={query.data?.agent.name ?? "Supervisor"}
      drafts={drafts}
      queryThread={queryThread}
      loading={(!query.data && query.loading) || (!items.length && !linked.data && linked.loading)}
      items={items}
      sessionActions={sessions.flatMap((session) => session.actions)}
      focus={restored.reply ? { id: restored.reply, part: restored.part } : undefined}
      upcoming={query.data?.upcoming ?? []}
      end={
        <>
          {query.data?.threadId === queryThread && query.end}
          {linked.data?.threadId === queryThread && linked.end}
        </>
      }
      onRetry={failure?.retry}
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
      onCancelUpcoming={({ id, dueAt, kind }) => {
        void run(async () => {
          if (kind === "wake") await client.commands["wakes.cancel"]({ wakeId: id });
          else await client.commands["ui.activity.cancel"]({ agentId, routineId: id, dueAt });
          await query.refresh();
        });
      }}
      onThread={(thread) => {
        setQueryThread(thread);
        stopSeeking();
        // A remembered message no longer matches what is shown.
        if (client.page.params().reply)
          void client.page.updateParams({ thread: null, reply: null, part: null }).catch(() => undefined);
      }}
      onToggle={(enabled) => {
        void run(async () => {
          if (!query.data) return;
          await client.commands["state.set-enabled"]({ agentId, expectedRevision: query.data.stateRevision, enabled });
          await query.refresh();
        });
      }}
      onAction={(_actionId, itemId) => {
        const source = sessions.find((session) => session.turns.some((turn) => turn.id === itemId));
        if (source) void run(() => client.navigation.open(source.target));
        else void run(() => client.commands["ui.activity.open"]({ agentId, itemId }));
      }}
    />
  );
}
function ProjectActivity(props: ScreenProps) {
  const { client, readProjectHarness, t } = props;
  const [id, setId] = useState(props.agentId);
  const [error, setError] = useState<string>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (id) return;
    void attempt;
    let active = true;
    async function open() {
      const ensure = client.commands["ui.activity.ensure"];
      const existing = await ensure({});
      if (existing || !active) return existing;
      const harness = await readProjectHarness?.();
      if (!active) return;
      if (!harness)
        throw new Error(
          t("agents.missingHarness", "Choose an installed default agent in project settings, then retry."),
        );
      return ensure({ harness });
    }
    void open().then(
      (saved) => {
        if (active && saved) setId(saved);
      },
      (reason) => {
        if (active) setError(errorMessage(reason));
      },
    );
    return () => {
      active = false;
    };
  }, [client, id, readProjectHarness, t, attempt]);
  if (id) return <AgentActivity {...props} agentId={id} />;
  if (error)
    return (
      <ErrorMessage
        persistent
        error={error}
        t={t}
        onRetry={() => {
          setError(undefined);
          retry((n) => n + 1);
        }}
      />
    );
  return <LoadingIndicator t={t} />;
}
export default entry(ProjectActivity);
