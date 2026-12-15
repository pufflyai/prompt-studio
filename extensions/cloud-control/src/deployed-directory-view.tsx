import "@pstdio/ui/style.css";
import { Button, ChakraProvider, Stack, Text } from "@chakra-ui/react";
import { accountEvents, createWebviewClient, defineExtensionView } from "@pstdio/sdk/extensions";
import { useWebviewScope, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { psTheme } from "@pstdio/ui";
import { type ReactNode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { listExtensions, listUsers } from "./deployed-directory";
import { MonitoringAction, MonitoringError, type Translate } from "./workspace-monitoring-ui";

type Commands = { "deployed.users-list": typeof listUsers; "deployed.psx-list": typeof listExtensions };
interface Page<Row> {
  items: Row[];
  nextCursor: string | null;
}
export interface TableProps<Row> {
  rows: Row[];
  locale: string;
  t: Translate;
  actions?: ReactNode;
}

interface DirectoryProps<Row> {
  read: (cursor: string | undefined, signal: AbortSignal) => Promise<Page<Row>>;
  Table: (props: TableProps<Row>) => ReactNode;
  locale: string;
  t: Translate;
  refresh: () => void;
}

export function Directory<Row>({ read, Table, locale, t, refresh }: DirectoryProps<Row>) {
  const [page, setPage] = useState<Page<Row>>();
  const [request, setRequest] = useState<{ cursor?: string }>({});
  const [error, setError] = useState<string>();
  useEffect(() => {
    const abort = new AbortController();
    const load = async () => {
      try {
        const next = await read(request.cursor, abort.signal);
        if (abort.signal.aborted) return;
        setPage((previous) => ({ ...next, items: [...(previous?.items ?? []), ...next.items] }));
      } catch (error) {
        if (!abort.signal.aborted) setError(error instanceof Error ? error.message : String(error));
      }
    };
    void load();
    return () => abort.abort();
  }, [read, request]);
  const retry = () => {
    setError(undefined);
    setRequest({ ...request });
  };
  const more = page?.nextCursor;
  const loadMore = () => {
    if (more && !error && request.cursor !== more) setRequest({ cursor: more });
  };
  return (
    <Stack
      h="100dvh"
      minH="0"
      bg="bg"
      color="fg"
      onScrollCapture={({ target }) => {
        if (
          target instanceof HTMLElement &&
          target.scrollTop > 0 &&
          target.scrollHeight - target.scrollTop - target.clientHeight < 240
        )
          loadMore();
      }}
    >
      {error && <MonitoringError message={error} retry={retry} t={t} />}
      {!page && !error && (
        <Text role="status" p="md">
          {t("cloud-workspaces.monitoring-loading-count", "Loading…")}
        </Text>
      )}
      {page && (
        <Table
          rows={page.items}
          t={t}
          locale={locale}
          actions={
            <>
              {more && (
                <Button size="xs" variant="ghost" disabled={!!error || request.cursor === more} onClick={loadMore}>
                  {t("cloud-workspaces.directory-more", "Load more")}
                </Button>
              )}
              <MonitoringAction label={t("cloud-workspaces.refresh", "Refresh")} icon="refresh" onClick={refresh} />
            </>
          }
        />
      )}
    </Stack>
  );
}

type Client = ReturnType<typeof createWebviewClient<Commands>>;
export function directoryView<Row>(
  read: (client: Client, cursor: string | undefined, signal: AbortSignal) => Promise<Page<Row>>,
  Table: (props: TableProps<Row>) => ReactNode,
) {
  return defineExtensionView({
    render({ mount, host, locale, t }) {
      const client = createWebviewClient<Commands>(host);
      const root = createRoot(mount);
      const load = (cursor: string | undefined, signal: AbortSignal) => read(client, cursor, signal);
      function View() {
        const scope = useWebviewScope(client.queries);
        const visible = useWebviewVisibility();
        const [revision, setRevision] = useState(0);
        useEffect(() => client.events.subscribe(accountEvents.changed, () => setRevision((value) => value + 1)), []);
        return (
          visible && (
            <Directory
              read={load}
              Table={Table}
              locale={locale}
              t={t}
              key={`${scope}:${revision}`}
              refresh={() => setRevision((value) => value + 1)}
            />
          )
        );
      }
      root.render(
        <ChakraProvider value={psTheme}>
          <View />
        </ChakraProvider>,
      );
      return () => root.unmount();
    },
  });
}
