import "@pstdio/ui/style.css";
import { Box, Button, HStack, Text } from "@chakra-ui/react";
import { createWebviewClient, defineExtensionView, type ExtensionViewRenderContext } from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery, useWebviewScope } from "@pstdio/sdk/extensions/react";
import { AlertMessage, ChakraProvider, psTheme } from "@pstdio/ui";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { changed, type Message, projectActivity, type Thread } from "./shared";
import type { supervisorCommands } from "./supervisor";
import { Composer, SupervisorShell, Transcript } from "./supervisor-view";

type Client = ReturnType<typeof createWebviewClient<typeof supervisorCommands>>;

function ThreadMessages({ client, threadId }: { client: Client; threadId: string }) {
  const [query] = useState(() => client.commands.messages.query({ threadId }, { events: [changed] }));
  const result = useWebviewCommandQuery(query);
  const [earlier, setEarlier] = useState<Message[]>([]);
  const [cursor, setCursor] = useState<string | null>();
  const [error, setError] = useState<string>();
  const [retrying, setRetrying] = useState(false);
  const current = result.data?.messages ?? [];
  const answered = new Set(current.map(({ replyToId }) => replyToId));
  const unanswered = current.findLast((message) => message.role === "user" && !answered.has(message.id));
  const unansweredId = unanswered?.id;
  const unansweredTime = unanswered?.time;
  const [retryableId, setRetryableId] = useState<string>();
  useEffect(() => {
    if (!unansweredId || !unansweredTime) return;
    const delay = Math.max(0, Date.parse(unansweredTime) + 15_000 - Date.now());
    const timer = setTimeout(() => setRetryableId(unansweredId), delay);
    return () => clearTimeout(timer);
  }, [unansweredId, unansweredTime]);
  const retryReply = async () => {
    if (!unanswered) return;
    setError(undefined);
    setRetrying(true);
    try {
      await client.commands.retry({ threadId, entryId: unanswered.id });
    } catch (error) {
      setError(String(error));
    } finally {
      setRetrying(false);
    }
  };
  const currentIds = new Set(current.map(({ id }) => id));
  const more = cursor === undefined ? result.data?.cursor : cursor;
  const loadEarlier = async () => {
    if (!more) return;
    try {
      const page = await client.commands.messages({ threadId, cursor: more });
      setEarlier((messages) =>
        Array.from(new Map([...page.messages, ...messages].map((row) => [row.id, row])).values()),
      );
      setCursor(page.cursor);
    } catch (error) {
      setError(String(error));
    }
  };
  return (
    <Transcript
      messages={[...earlier.filter(({ id }) => !currentIds.has(id)), ...current]}
      footer={
        unanswered &&
        (retryableId === unanswered.id ? (
          <Button size="sm" variant="ghost" alignSelf="start" loading={retrying} onClick={() => void retryReply()}>
            Retry reply
          </Button>
        ) : (
          <Text role="status" color="fg.muted">
            Waiting for Hermes…
          </Text>
        ))
      }
    >
      {more && (
        <Button alignSelf="start" variant="ghost" size="sm" onClick={() => void loadEarlier()}>
          Earlier messages
        </Button>
      )}
      {(result.error || error) && (
        <AlertMessage status="error" title="Could not load messages">
          {String(result.error ?? error)}
        </AlertMessage>
      )}
      {result.loading && (
        <Text role="status" color="fg.muted">
          Loading messages…
        </Text>
      )}
      {result.data && !current.length && threadId === projectActivity && (
        <Text color="fg.muted">Completed tickets and other project updates will appear here.</Text>
      )}
    </Transcript>
  );
}

function App({ host }: { host: ExtensionViewRenderContext["host"] }) {
  const [client] = useState(() => createWebviewClient<typeof supervisorCommands>(host));
  const scope = useWebviewScope(client.queries);
  return <ScopedSupervisor key={scope} client={client} />;
}

function ScopedSupervisor({ client }: { client: Client }) {
  const [threadQuery] = useState(() => client.commands.threads.query({}, { events: [changed] }));
  const [statusQuery] = useState(() => client.commands.status.query(undefined));
  const listing = useWebviewCommandQuery(threadQuery);
  const status = useWebviewCommandQuery(statusQuery);
  const [selected, setSelected] = useState<Thread>();
  const [extra, setExtra] = useState<Thread[]>([]);
  const [cursor, setCursor] = useState<string | null>();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftKey = selected?.id ?? "new";
  const message = drafts[draftKey] ?? "";
  const changeDraft = (text: string) => setDrafts((before) => ({ ...before, [draftKey]: text }));
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const threads = Array.from(
    new Map([...(listing.data?.threads ?? []), ...extra].map((thread) => [thread.id, thread])).values(),
  );
  const more = cursor === undefined ? listing.data?.cursor : cursor;
  const loadMore = async () => {
    if (!more) return;
    try {
      const page = await client.commands.threads({ cursor: more });
      setExtra((previous) => [...previous, ...page.threads]);
      setCursor(page.cursor);
    } catch (error) {
      setError(String(error));
    }
  };
  const activity = selected?.id === projectActivity;
  const select = (id?: string) => {
    if (sending) return;
    setError(undefined);
    if (id === projectActivity) {
      setSelected({ id, title: "Project activity" });
      return;
    }
    setSelected(threads.find((thread) => thread.id === id));
  };
  const send = async (text: string) => {
    setSending(true);
    setError(undefined);
    try {
      const response = await client.commands.send({
        message: text,
        ...(selected?.id ? { threadId: selected.id } : {}),
      });
      setSelected(response.thread);
      changeDraft("");
      setError(response.warning);
      listing.refresh();
    } catch (error) {
      setError(String(error));
    } finally {
      setSending(false);
    }
  };
  const connected = status.data?.connected === true;
  const connectionLabel = connected ? "Hermes connected" : "Hermes disconnected";
  return (
    <SupervisorShell
      active={selected?.id}
      threads={threads}
      select={select}
      more={
        more && (
          <Button size="sm" variant="ghost" onClick={() => void loadMore()}>
            Older threads
          </Button>
        )
      }
    >
      <HStack
        justify="space-between"
        px="md"
        py="sm"
        borderBottomWidth="1px"
        borderColor="border.subtle"
        flexShrink="0"
      >
        <Text textStyle="label/L" truncate>
          {selected?.title ?? "New thread"}
        </Text>
        <Text textStyle="label/XS" color="fg.muted" flexShrink="0" role="status">
          {status.loading ? "Checking Hermes…" : connectionLabel}
        </Text>
      </HStack>
      {!connected && !status.loading && (
        <HStack px="md" py="sm" align="start" gap="sm">
          <Text textStyle="paragraph/S/regular" flex="1">
            In Extensions, open Hermes → Settings → Connections. Enter the gateway URL and API key.
          </Text>
          <Button size="sm" variant="outline" onClick={status.refresh}>
            Check connection
          </Button>
        </HStack>
      )}
      {(error || listing.error) && (
        <AlertMessage status="error" title="Supervisor action failed">
          {String(error ?? listing.error)}
        </AlertMessage>
      )}
      {selected ? (
        <ThreadMessages key={selected.id} client={client} threadId={selected.id} />
      ) : (
        <Box flex="1" minH="0" px="lg" py="md">
          <Text color="fg.muted">Send a message to start a new thread with Hermes.</Text>
        </Box>
      )}
      {!activity && (
        <Composer
          message={message}
          sending={sending}
          ready={connected}
          onChange={changeDraft}
          send={(text) => void send(text)}
        />
      )}
    </SupervisorShell>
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
