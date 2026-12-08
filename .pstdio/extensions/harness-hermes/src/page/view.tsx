import "@pstdio/ui/style.css";
import { Button, Center, HStack, Spinner, Stack, Text } from "@chakra-ui/react";
import {
  createWebviewClient,
  defineExtensionView,
  type ExtensionViewRenderContext,
  eventRef,
  sessionBrowser,
  viewDataEvents,
} from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery, useWebviewScope, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { Activity, AlertMessage, ChakraProvider, psTheme } from "@pstdio/ui";
import { useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import type { instanceCommands } from "../instance";
import type { pageCommands } from "./contributions";
import { HermesPage } from "./hermes-page";

interface HostProps {
  projectId: string;
}
type Commands = typeof pageCommands & typeof instanceCommands;
const changed = eventRef({ extensionId: "pstdio.harness-hermes", id: "changed" });
const choices = [
  { value: "local", label: "Local Hermes" },
  { value: "server", label: "Remote Hermes" },
  { value: "cloud", label: "Prompt Studio Cloud" },
] as const;
function App({ context, projectId }: { context: ExtensionViewRenderContext<HostProps>; projectId: string }) {
  const [client] = useState(() => createWebviewClient<Commands>(context.host));
  useWebviewScope(client.queries);
  const visible = useWebviewVisibility();
  const [query] = useState(() =>
    client.commands.read.query(undefined, { events: [viewDataEvents.sessionsChanged, changed] }),
  );
  const hermes = useWebviewCommandQuery(query, visible);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [thread, setThread] = useState<string>();
  const perform = async (action: () => Promise<string>) => {
    setBusy(true);
    try {
      setFeedback(await action());
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };
  if (!hermes.data && hermes.error)
    return (
      <AlertMessage status="error" title="Could not load Supervisor">
        {String(hermes.error)}
      </AlertMessage>
    );
  if (!hermes.data)
    return (
      <Center h="100dvh">
        <Spinner />
      </Center>
    );
  const data = hermes.data;
  const openSession = (id: string) =>
    void client.navigation.open({
      kind: "page",
      page: sessionBrowser.pages.session,
      resource: { type: "session", id, projectId, extensionId: "pstdio", label: "Session" },
    });
  const entries = [...data.activity].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const roots = entries.filter((row) => !row.replyToId || !entries.some((parent) => parent.id === row.replyToId));
  return (
    <HermesPage
      data={data}
      openSession={openSession}
      activity={
        <Stack gap="sm">
          <HStack flexWrap="wrap" aria-label="Supervisor connection">
            {choices.map(({ value, label }) => (
              <Button
                key={value}
                size="sm"
                aria-pressed={data.target === value}
                disabled={busy}
                variant={data.target === value ? "subtle" : "ghost"}
                onClick={() =>
                  void perform(async () => {
                    await client.commands["instance.connect"]({ target: value });
                    return `Connected to ${label}`;
                  })
                }
              >
                {label}
              </Button>
            ))}
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  const result = await client.commands["cloud.deploy"]({});
                  return `Cloud workspace is ${result.state}. Select Prompt Studio Cloud when ready.`;
                })
              }
            >
              Deploy cloud Hermes
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  const result = await client.commands["cloud.status"]();
                  return [
                    `Cloud workspace is ${result.state}`,
                    result.reason,
                    result.expiresAt && `Expires ${new Date(result.expiresAt).toLocaleString()}`,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                })
              }
            >
              Cloud status
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                void perform(async () => {
                  const result = await client.commands["cloud.stop"]();
                  return `Cloud workspace is ${result.state}`;
                })
              }
            >
              Stop cloud Hermes
            </Button>
          </HStack>
          {feedback && <Text role="status">{feedback}</Text>}
          {roots.map((entry) => (
            <Activity.Comment
              key={entry.id}
              actor={entry.author}
              timestamp={new Date(entry.createdAt).toLocaleString()}
              actions={
                <Button variant="ghost" size="xs" onClick={() => setThread(entry.id)}>
                  Reply
                </Button>
              }
              replies={entries
                .filter((reply) => reply.replyToId === entry.id)
                .map((reply) => (
                  <Activity.Reply key={reply.id} actor={reply.author}>
                    {reply.body}
                  </Activity.Reply>
                ))}
            >
              {entry.body}
            </Activity.Comment>
          ))}
          {thread && (
            <Button size="xs" variant="ghost" onClick={() => setThread(undefined)}>
              Cancel reply
            </Button>
          )}
          <Activity.Composer
            disabled={busy}
            placeholder={thread ? "Reply in thread…" : "Message Supervisor…"}
            onSubmit={(message) =>
              void perform(async () => {
                await client.commands["activity.post"]({ message, thread });
                setThread(undefined);
                return "";
              })
            }
          />
        </Stack>
      }
    />
  );
}
function View({ context }: { context: ExtensionViewRenderContext<HostProps> }) {
  const props = useSyncExternalStore(context.propsStore.subscribe, context.propsStore.get, context.propsStore.get);
  return (
    <ChakraProvider value={psTheme}>
      <div style={{ height: "100dvh" }}>
        <App key={props.projectId} context={context} projectId={props.projectId} />
      </div>
    </ChakraProvider>
  );
}
export default defineExtensionView<HostProps>({
  render(context) {
    const root = createRoot(context.mount);
    root.render(<View context={context} />);
    return () => root.unmount();
  },
});
