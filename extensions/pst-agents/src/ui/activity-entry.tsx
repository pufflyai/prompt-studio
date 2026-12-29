// Chat UI loads language grammars that expect Prism on the webview global.
import "prismjs";
import { useCallback, useEffect, useState } from "react";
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

export function AgentActivity(props: ScreenProps) {
  const { client, agentId, t, pageParams = {} } = props;
  const readImage = useCallback(
    (runId: string, fileId: string) => client.commands["ui.activity.image"]({ agentId, runId, fileId }),
    [client, agentId],
  );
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
  type Page = NonNullable<typeof query.data>;
  type Row = Page["items"][number];
  type Reply = Pick<Row, "answer" | "opening">;
  const [replies, setReplies] = useState<{ page: Page; answers: Map<Row, Reply>; error?: string }>();
  const [loadReplies] = useState(() =>
    createReplyLoader<Row, Reply>(async (ids) =>
      (await client.commands["ui.activity.answers"]({ agentId, ids })).map((row) => ({
        answer: { answer: row.answer, opening: row.opening },
      })),
    ),
  );
  useEffect(() => {
    const page = query.data;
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
        if (active) setReplies({ page, answers: new Map(answers), error });
      });
    };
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
  }, [query.data, queryThread, loadReplies]);
  const currentReplies = replies?.page === query.data ? replies : undefined;
  const runs = visible.map((item) => ({
    ...item,
    opening: item.opening ?? replies?.answers.get(item)?.opening,
    answer: item.answer ?? replies?.answers.get(item)?.answer ?? null,
  }));
  const enabled = query.data?.agent.enabled ?? false;
  const messages = useSendMessages({ client, agentId, t, enabled, saved: currentItems, refresh: query.invalidate });
  const items = withPending(mergeActivity(runs, sessions), messages.pending, queryThread);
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
    { error: currentReplies?.error, retry: query.retry },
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
