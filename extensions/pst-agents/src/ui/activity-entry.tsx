// Chat UI loads language grammars that expect Prism on the webview global.
import "prismjs";
import { useCallback, useEffect, useState } from "react";
import type { MessagePart } from "./activity-message";
import { ActivityView } from "./activity-view";
import { createReplyLoader, errorMessage, mergeActivity, withPending } from "./model";
import { ErrorMessage, entry, LoadingIndicator, type ScreenProps, usePages } from "./shared";
import { restorableIds, restoredActivity, useActivityLinks, useLoadThroughReply } from "./use-activity-links";
import { useLinkedResources } from "./use-linked-resources";
import { useSendMessages } from "./use-send-messages";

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
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  // Back from a followed link restores the thread and message it was followed from.
  const [restored] = useState(() => restoredActivity(pageParams));
  const [queryThread, setQueryThread] = useState<string | undefined>(restored.thread);
  const linkHandler = useActivityLinks(client, queryThread, (message) =>
    setError(t("agents.linkFailed", "Could not open link: {{message}}", { message })),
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
  const enabled = query.data?.agent.enabled ?? false;
  const messages = useSendMessages({ client, agentId, t, enabled, saved: currentItems, refresh: query.invalidate });
  const items = withPending(mergeActivity(visible.map(replies.withReply), sessions), messages.pending, queryThread);
  const links = useLinkedResources(props, visible, sessions, (cause) => setError(errorMessage(cause)));
  const linkedError =
    linked.error ??
    (sessions.some((session) => session.unavailable)
      ? t("agents.unavailableHistory", "Some session messages could not be loaded.")
      : undefined);
  const failure = [
    { error, retry: undefined },
    { error: query.error, retry: query.retry },
    { error: linkedError, retry: linked.retry },
    { error: replies.error, retry: query.retry },
  ].find((entry) => entry.error);
  const run = async (operation: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await operation();
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ActivityView
      t={t}
      enabled={enabled}
      files={messages.files}
      readImage={readImage}
      readMessage={readMessage}
      linkHandler={linkHandler}
      onFiles={messages.setFiles}
      busy={busy || !query.data}
      refreshing={query.loading}
      error={failure?.error}
      sentKey={messages.sentKey}
      onRetrySend={messages.retry}
      onEditSend={messages.edit}
      name={query.data?.agent.name ?? "Supervisor"}
      drafts={messages.drafts}
      editing={messages.editing}
      queryThread={queryThread}
      loading={(!query.data && query.loading) || (!items.length && !linked.data && linked.loading)}
      items={items}
      {...links}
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
      onDraft={messages.setDraft}
      onSubmit={(prompt, threadId) => {
        setError(undefined);
        messages.send(prompt, threadId);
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
