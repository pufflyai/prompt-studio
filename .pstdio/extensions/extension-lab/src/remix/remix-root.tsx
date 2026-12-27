import "@pstdio/ui/style.css";
import { Box, Button, Text } from "@chakra-ui/react";
import { createWebviewClient, type GuestHost, type NavigationTarget } from "@pstdio/sdk/extensions";
import { createReactView, useWebviewCommandQuery, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, EmptyState, psTheme } from "@pstdio/ui";
import { type ComponentType, useEffect, useEffectEvent, useRef, useState } from "react";
import { examplesChanged } from "../state-events";
import type { remixCommands } from "./commands";
import { issueRef, openIssue } from "./refs";

export interface RemixView {
  client: ReturnType<typeof createWebviewClient<typeof remixCommands>>;
  open(issueId: string): void;
  navigate(target: NavigationTarget): void;
  /** The address of an issue, for links in Markdown. */
  scope: { extensionId: string; projectId: string };
}

// Both read again whenever an example changes, whoever changed it.
const events = [examplesChanged];
/** A hidden view hears no events, and leaving a page stops its read, so both read again on the way back. */
const useReadOnReturn = <Query extends { refresh(): void }>(query: Query) => {
  const visible = useWebviewVisibility();
  const wasVisible = useRef(visible);
  const refresh = useEffectEvent(() => query.refresh());
  useEffect(() => {
    if (visible && !wasVisible.current) refresh();
    wasVisible.current = visible;
  }, [visible]);
  return query;
};
export const useRelease = ({ client }: RemixView) =>
  useReadOnReturn(useWebviewCommandQuery(client.commands["remix.release"].query(undefined, { events })));
export const useActivity = ({ client }: RemixView) =>
  useReadOnReturn(useWebviewCommandQuery(client.commands["remix.activity"].query(undefined, { events })));

const Provider = (props: { host: GuestHost; projectId?: string; View: ComponentType<{ remix: RemixView }> }) => {
  const { host, projectId = "", View } = props;
  const [client] = useState(() => createWebviewClient<typeof remixCommands>(host));
  const scope = { extensionId: host.extensionId!, projectId };
  const navigate = (target: NavigationTarget) => void host.call("navigation.open", { target });
  const open = (id: string) => navigate(openIssue(issueRef(id, scope)));
  return (
    <ChakraProvider value={psTheme}>
      <Box h="100dvh" bg="bg" color="fg" overflow="hidden">
        <View remix={{ client, open, navigate, scope }} />
      </Box>
    </ChakraProvider>
  );
};

export const createRemixView = (View: ComponentType<{ remix: RemixView }>) =>
  createReactView<{ projectId?: string }>(({ host, props }) => (
    <Provider host={host} projectId={props.projectId} View={View} />
  ));

export const Retry = ({ onRetry }: { onRetry(): void }) => (
  <Button size="xs" onClick={onRetry}>
    Try again
  </Button>
);
export const Waiting = ({ error, onRetry }: { error?: unknown; onRetry(): void }) =>
  error ? (
    <EmptyState title="Could not read the release" description={String(error)}>
      <Retry onRetry={onRetry} />
    </EmptyState>
  ) : (
    <Text srOnly>Loading</Text>
  );
