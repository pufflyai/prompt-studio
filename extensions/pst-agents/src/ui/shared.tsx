import "@pstdio/ui/style.css";
import { Box, Button, CloseButton, HStack, Text } from "@chakra-ui/react";
import {
  createWebviewClient,
  defineExtensionView,
  type ExtensionViewRenderContext,
  type WebviewHostProps,
} from "@pstdio/sdk/extensions";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { type ComponentType, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import type { uiCommandMap } from "../agent-ui";
import { createLoader, mergePage, subscribeAgentData } from "./model";

export type Client = ReturnType<typeof createWebviewClient<typeof uiCommandMap>>;
export type Translate = ExtensionViewRenderContext["t"];
export interface ScreenProps {
  client: Client;
  agentId: string;
  section?: string;
  t: Translate;
}
export function ErrorMessage({ error, onRetry, t }: { error?: string; onRetry?: () => void; t?: Translate }) {
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!error) setDismissed(false);
  }, [error]);
  return (
    <HStack minH="8" role={error && !dismissed ? "alert" : undefined}>
      {error && !dismissed && (
        <>
          <Text color="fg.error" flex="1" lineClamp={1} title={error}>
            {error}
          </Text>
          {onRetry && (
            <Button size="2xs" variant="ghost" onClick={onRetry}>
              {t?.("agents.retry", "Retry") ?? "Retry"}
            </Button>
          )}
          <CloseButton
            size="2xs"
            aria-label={t?.("agents.dismissError", "Dismiss error") ?? "Dismiss error"}
            onClick={() => setDismissed(true)}
          />
        </>
      )}
    </HStack>
  );
}
export function useRead<T>(client: Client, read: () => Promise<T>, activity = false) {
  const current = useRef(read);
  current.current = read;
  const [loader] = useState(() =>
    createLoader(
      () => current.current(),
      (refresh) => subscribeAgentData(client.events, refresh, activity),
    ),
  );
  useEffect(() => loader.start(), [loader]);
  return { ...useSyncExternalStore(loader.subscribe, loader.get, loader.get), refresh: loader.refresh };
}
export function EndOfList({ active, load }: { active: boolean; load: () => void }) {
  const element = useRef<HTMLDivElement>(null);
  const current = useRef(load);
  current.current = load;
  useEffect(() => {
    if (!active || !element.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.isIntersecting) current.current();
    });
    observer.observe(element.current);
    return () => observer.disconnect();
  }, [active]);
  return <Box ref={element} />;
}
export function usePages<T extends { items: { id: string }[]; nextCursor: string | null }>(
  client: Client,
  read: (cursor?: string) => Promise<T>,
  activity = false,
) {
  const query = useRead(client, () => read(), activity);
  const [extra, setExtra] = useState<T["items"]>([]);
  const [cursor, setCursor] = useState<string | null>();
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string>();
  const page = useRef(query.data);
  page.current = query.data;
  const inFlight = useRef(false);
  const paged = useRef(false);
  useEffect(() => {
    if (query.data) {
      setExtra((items) => mergePage(query.data!.items, items) as T["items"]);
      if (!paged.current) setCursor(query.data.nextCursor);
    }
  }, [query.data]);
  const load = async () => {
    const nextCursor = cursor === undefined ? query.data?.nextCursor : cursor;
    if (inFlight.current || !nextCursor) return;
    const before = query.data;
    inFlight.current = true;
    setLoadingMore(true);
    try {
      const next = await read(nextCursor);
      if (page.current === before) {
        setExtra((items) => mergePage(items, next.items) as T["items"]);
        paged.current = true;
        setCursor(next.nextCursor);
      }
    } catch (cause) {
      if (page.current === before) setError(String(cause));
    } finally {
      inFlight.current = false;
      setLoadingMore(false);
    }
  };
  return {
    ...query,
    items: mergePage(query.data?.items ?? [], extra) as T["items"],
    retry: error
      ? () => {
          setError(undefined);
          void load();
        }
      : query.refresh,
    error: error ?? query.error,
    end: (
      <EndOfList
        active={!!(cursor === undefined ? query.data?.nextCursor : cursor) && !loadingMore && !error}
        load={() => {
          void load();
        }}
      />
    ),
  };
}
// Non-document forms have no generic public host dirty guard. Retain drafts in mounted
// settings tabs and warn on browser unload; native text editing grants are not these records.
export function useDraftGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
}
export function entry(Screen: ComponentType<ScreenProps>) {
  function Root({ context }: { context: ExtensionViewRenderContext<WebviewHostProps> }) {
    const props = useSyncExternalStore(context.propsStore.subscribe, context.propsStore.get, context.propsStore.get);
    const [client] = useState(() => createWebviewClient<typeof uiCommandMap>(context.host));
    const agentId = String(props.resource?.id ?? props.pageParams.agentId ?? "");
    const scope = JSON.stringify([props.projectId, props.queryScope, agentId]);
    return (
      <ChakraProvider value={psTheme}>
        <Screen
          key={scope}
          client={client}
          agentId={agentId}
          section={typeof props.pageParams["settings-tab"] === "string" ? props.pageParams["settings-tab"] : undefined}
          t={context.t}
        />
      </ChakraProvider>
    );
  }
  return defineExtensionView<WebviewHostProps>({
    render(context) {
      const root = createRoot(context.mount);
      root.render(<Root context={context} />);
      return () => root.unmount();
    },
  });
}
