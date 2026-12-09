import "@pstdio/ui/style.css";
import { Box, Button, HStack, Text } from "@chakra-ui/react";
import {
  createWebviewClient,
  defineExtensionView,
  type ExtensionViewRenderContext,
  type ResourceActivityEntry,
  sessionEvents,
} from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery, useWebviewScope } from "@pstdio/sdk/extensions/react";
import { Activity, AlertMessage, ChakraProvider, EmptyState, psTheme } from "@pstdio/ui";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { changed, harnessId } from "./shared";
import type { supervisorCommands } from "./supervisor";
import { CommentComposer, ConversationReply, formatTime, ProjectUpdate, SupervisorActivity } from "./supervisor-view";

type Client = ReturnType<typeof createWebviewClient<typeof supervisorCommands>>;

function SessionThread({ client, entryId, connected }: { client: Client; entryId: string; connected: boolean }) {
  const [query] = useState(() =>
    client.commands.conversation.query(
      { entryId },
      {
        events: [sessionEvents.started, sessionEvents.resumed, sessionEvents.completed],
      },
    ),
  );
  const { data, loading, error, refresh } = useWebviewCommandQuery(query);
  const waiting = data?.status === "in_progress" || data?.status === "queued";
  return (
    <>
      {data?.replies.map((reply) => (
        <ConversationReply key={reply.id} reply={reply} />
      ))}
      {error && (
        <AlertMessage status="error" title="Could not read the Hermes session">
          {String(error)}
        </AlertMessage>
      )}
      {(loading || waiting) && (
        <Text role="status" p="sm" color="fg.muted">
          {waiting ? "Waiting for Hermes…" : "Loading conversation…"}
        </Text>
      )}
      {!waiting && data?.status === "cancelled" && (
        <Text role="status" p="sm" color="fg.muted">
          Hermes was stopped.
        </Text>
      )}
      {data && (
        <Box px="md" py="sm">
          <CommentComposer
            ready={connected}
            placeholder="Reply to Hermes"
            submitLabel="Reply"
            send={async (message) => {
              await client.commands.reply({ entryId, message });
              refresh();
            }}
          />
        </Box>
      )}
    </>
  );
}

function ProjectComment({
  client,
  entry,
  expanded,
  connected,
  toggle,
}: {
  client: Client;
  entry: ResourceActivityEntry;
  expanded: boolean;
  connected: boolean;
  toggle(): void;
}) {
  const [busy, setBusy] = useState(false);
  const [retrySessionId, setRetrySessionId] = useState<string>();
  const [error, setError] = useState<string>();
  const sessionId = entry.sessionId ?? retrySessionId;
  const needsSession = !sessionId && entry.target?.harnessId === harnessId;
  const openSession = async (id: string) => {
    setError(undefined);
    try {
      await client.navigation.open({
        kind: "page",
        page: { kind: "page", extensionId: "pstdio", id: "session" },
        resource: { type: "session", extensionId: "pstdio", projectId: entry.resource.projectId, id },
      });
    } catch (error) {
      setError(String(error));
    }
  };
  const retry = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const result = await client.commands.retry({ entryId: entry.id });
      setRetrySessionId(result.sessionId);
      if (!expanded) toggle();
    } catch (error) {
      setError(String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Activity.Comment
      actor={{ name: entry.author.name }}
      timestamp={formatTime(entry.createdAt)}
      tone={entry.author.type === "user" ? "sent" : "default"}
      replies={
        expanded && sessionId ? (
          <SessionThread key={sessionId} client={client} entryId={entry.id} connected={connected} />
        ) : undefined
      }
      composer={
        (sessionId || needsSession || error) && (
          <Box p="sm">
            {sessionId && (
              <HStack gap="xs" flexWrap="wrap">
                <Button size="xs" variant="ghost" aria-expanded={expanded} onClick={toggle}>
                  {expanded ? "Hide replies" : "Show replies"}
                </Button>
                <Button size="xs" variant="ghost" onClick={() => void openSession(sessionId)}>
                  Open Hermes session
                </Button>
              </HStack>
            )}
            {needsSession && (
              <AlertMessage
                status="error"
                title="Hermes session could not start"
                endElement={
                  <Button size="xs" onClick={() => void retry()} loading={busy} disabled={!connected}>
                    Retry
                  </Button>
                }
              >
                {entry.handoffError ?? "Retry to start a session for this comment."}
              </AlertMessage>
            )}
            {error && (
              <Text role="alert" color="fg.error">
                {error}
              </Text>
            )}
          </Box>
        )
      }
    >
      {entry.body}
    </Activity.Comment>
  );
}

function App({ host }: { host: ExtensionViewRenderContext["host"] }) {
  const [client] = useState(() => createWebviewClient<typeof supervisorCommands>(host));
  const scope = useWebviewScope(client.queries);
  return <ScopedSupervisor key={scope} client={client} />;
}

function ActivityBoundary({ loading, load }: { loading: boolean; load(): void }) {
  const ref = useRef<HTMLDivElement>(null);
  const loadMore = useEffectEvent(load);
  useEffect(() => {
    if (!ref.current || loading) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) loadMore();
      },
      { rootMargin: "160px" },
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [loading]);
  return (
    <Box
      ref={ref}
      minH="1px"
      role={loading ? "status" : undefined}
      aria-label={loading ? "Loading earlier activity" : undefined}
    />
  );
}

const mergeActivity = (current: ResourceActivityEntry[], incoming: ResourceActivityEntry[]) =>
  [...new Map([...current, ...incoming].map((entry) => [entry.id, entry])).values()].sort(
    (a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
  );

function ScopedSupervisor({ client }: { client: Client }) {
  const [activityQuery] = useState(() => client.commands.activity.query({}, { events: [changed] }));
  const [statusQuery] = useState(() => client.commands.status.query(undefined));
  const activity = useWebviewCommandQuery(activityQuery);
  const status = useWebviewCommandQuery(statusQuery);
  const [expanded, setExpanded] = useState<string>();
  const [entries, setEntries] = useState<ResourceActivityEntry[]>([]);
  const [cursor, setCursor] = useState<string | null>();
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    const current = activity.data?.items;
    if (current) setEntries((previous) => mergeActivity(previous, current));
  }, [activity.data]);
  const nextCursor = cursor === undefined ? activity.data?.nextCursor : cursor;
  const connected = status.data?.connected === true;
  const connectionLabel = connected ? "Hermes connected" : "Hermes disconnected";
  const loadEarlier = async () => {
    if (!nextCursor) return;
    setLoadingOlder(true);
    setError(undefined);
    try {
      const page = await client.commands.activity({ cursor: nextCursor });
      setEntries((previous) => mergeActivity(page.items, previous));
      setCursor(page.nextCursor);
    } catch (error) {
      setError(String(error));
    } finally {
      setLoadingOlder(false);
    }
  };
  return (
    <SupervisorActivity
      actions={
        <Text role="status" textStyle="label/XS" color="fg.muted">
          {status.loading ? "Checking Hermes…" : connectionLabel}
        </Text>
      }
      composer={
        <CommentComposer
          ready={connected}
          send={async (message) => {
            const { entryId } = await client.commands.send({ message });
            setExpanded(entryId);
            activity.refresh();
          }}
        />
      }
    >
      {!connected && !status.loading && (
        <AlertMessage
          status="info"
          title="Connect Hermes"
          endElement={
            <Button size="xs" variant="outline" onClick={status.refresh}>
              Check connection
            </Button>
          }
        >
          Enter the gateway URL and API key under Extensions → Hermes → Settings → Connections.
        </AlertMessage>
      )}
      {(activity.error || error) && (
        <AlertMessage status="error" title="Could not load activity">
          {String(activity.error ?? error)}
        </AlertMessage>
      )}
      {activity.loading && !entries.length && (
        <Text role="status" color="fg.muted">
          Loading activity…
        </Text>
      )}
      {activity.data && !entries.length && (
        <EmptyState
          title="No project activity yet"
          description="Leave a comment to start a conversation with Hermes."
        />
      )}
      {entries.map((entry) =>
        entry.kind === "change" ? (
          <ProjectUpdate key={entry.id} body={entry.body} createdAt={entry.createdAt} />
        ) : (
          <ProjectComment
            key={entry.id}
            client={client}
            entry={entry}
            expanded={expanded === entry.id}
            connected={connected}
            toggle={() => setExpanded((previous) => (previous === entry.id ? undefined : entry.id))}
          />
        ),
      )}
      {nextCursor && !error && <ActivityBoundary loading={loadingOlder} load={() => void loadEarlier()} />}
      {nextCursor && error && (
        <Button size="sm" variant="ghost" alignSelf="start" loading={loadingOlder} onClick={() => void loadEarlier()}>
          Retry loading activity
        </Button>
      )}
    </SupervisorActivity>
  );
}

export default defineExtensionView({
  render({ mount, host }) {
    const root = createRoot(mount);
    root.render(
      <ChakraProvider value={psTheme}>
        <Box h="100dvh" w="full" minH="0" overflow="hidden">
          <App host={host} />
        </Box>
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});
