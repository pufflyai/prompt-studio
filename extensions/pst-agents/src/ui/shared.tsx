import "@pstdio/ui/style.css";
import { Box, Button, CloseButton, HStack, Spinner, Text } from "@chakra-ui/react";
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
import { type ActivityScope, createLoader, errorMessage, readPages, refreshRows, subscribeAgentData } from "./model";

export type Client = ReturnType<typeof createWebviewClient<typeof uiCommandMap>>;
export type Translate = ExtensionViewRenderContext["t"];
export interface ScreenProps {
  client: Client;
  agentId: string;
  readProjectHarness?: () => Promise<
    { harnessId: string; model?: string; params?: Record<string, string | boolean> } | undefined
  >;
  section?: string;
  /** Page parameters such as the Activity thread and message to restore. */
  pageParams?: Record<string, unknown>;
  locale?: string;
  t: Translate;
}
export function LoadingIndicator({ t }: { t: Translate }) {
  return (
    <Box role="status" aria-label={t("agents.loading", "Loading…")} alignSelf="center" py="md">
      <Spinner />
    </Box>
  );
}

export function ErrorMessage({
  error,
  onRetry,
  t,
  persistent,
}: {
  persistent?: boolean;
  error?: string;
  onRetry?: () => void;
  t?: Translate;
}) {
  const [dismissed, setDismissed] = useState(false);
  useEffect(() => {
    if (!error) setDismissed(false);
  }, [error]);
  if (!error || dismissed) return null;
  return (
    <HStack minH="8" role="alert">
      <Text color="fg.error" flex="1" lineClamp={persistent ? undefined : 1} title={error}>
        {error}
      </Text>
      {onRetry && (
        <Button size="2xs" variant="ghost" onClick={onRetry}>
          {t?.("agents.retry", "Retry") ?? "Retry"}
        </Button>
      )}
      {!persistent && (
        <CloseButton
          size="2xs"
          aria-label={t?.("agents.dismissError", "Dismiss error") ?? "Dismiss error"}
          onClick={() => setDismissed(true)}
        />
      )}
    </HStack>
  );
}
export function useRead<T>(
  client: Client,
  read: () => Promise<T>,
  activity: boolean | "sessions" | ((data: T) => ActivityScope[]) = false,
  patch?: (data: T, ids: string[]) => Promise<T>,
) {
  const latestPatch = useRef(patch);
  latestPatch.current = patch;
  const current = useRef(read);
  current.current = read;
  const [loader] = useState(() =>
    createLoader(
      () => current.current(),
      (refresh, current) =>
        subscribeAgentData(
          client.events,
          refresh,
          activity === "sessions" ? activity : !!activity,
          typeof activity === "boolean"
            ? undefined
            : () => {
                const data = current();
                if (!data) return;
                return activity === "sessions" ? [] : activity(data);
              },
        ),
      (data, ids) => latestPatch.current?.(data, ids) ?? current.current(),
    ),
  );
  useEffect(() => loader.start(), [loader]);
  return {
    ...useSyncExternalStore(loader.subscribe, loader.get, loader.get),
    refresh: loader.refresh,
    invalidate: loader.invalidate,
    beginPage: loader.beginPage,
    snapshot: loader.get,
    replaceData: loader.replaceData,
  };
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
  read: (cursor?: string, ids?: string[]) => Promise<T>,
  activity: boolean | "sessions" | ((data: T) => ActivityScope[]) = false,
  scope?: string,
) {
  const currentScope = useRef(scope);
  const pages = useRef(1);
  const query = useRead(
    client,
    () => readPages(read, pages.current),
    activity,
    (data, ids) =>
      refreshRows(
        data,
        ids,
        async (selected) => (await read(undefined, selected)).items,
        activity === "sessions" ? activity : undefined,
      ),
  );
  useEffect(() => {
    if (currentScope.current === scope) return;
    currentScope.current = scope;
    pages.current = 1;
    void query.refresh();
  }, [scope, query.refresh]);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failure, setFailure] = useState<{ cursor: string; message: string }>();
  const error = failure?.cursor === query.data?.nextCursor ? failure?.message : undefined;
  const inFlight = useRef(false);
  const load = async () => {
    const before = query.snapshot();
    if (before.loading) return;
    const cursor = before.data?.nextCursor;
    if (inFlight.current || !cursor) return;
    inFlight.current = true;
    setFailure(undefined);
    const finish = query.beginPage();
    setLoadingMore(true);
    try {
      const next = await readPages(read, pages.current + 1, error ? undefined : before.data);
      if (query.snapshot() === before) {
        pages.current++;
        query.replaceData(next);
      }
    } catch (cause) {
      if (query.snapshot() === before) setFailure({ cursor, message: errorMessage(cause) });
    } finally {
      finish();
      inFlight.current = false;
      setLoadingMore(false);
    }
  };
  return {
    ...query,
    items: (query.data?.items ?? []) as T["items"],
    retry: error ? load : query.refresh,
    error: error ?? query.error,
    hasMore: !!query.data?.nextCursor,
    loadMore: () => {
      void load();
    },
    end: (
      <EndOfList
        active={!!query.data?.nextCursor && !query.loading && !loadingMore && !error}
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
    const [readProjectHarness] = useState(() => async () => {
      const result = await context.host.call("harnesses.read", { harnessId: undefined, preferProjectDefault: true });
      if (!("usedProjectDefaults" in result) || !result.usedProjectDefaults)
        throw new Error(context.t("agents.updateHost", "Update Prompt Studio to use project defaults, then retry."));
      const selected = result.harnesses.find((h) => h.id === result.selection?.harnessId);
      if (!result.selection || !selected || selected.availability?.type === "NOT_FOUND") return;
      return { ...result.selection, params: result.defaults };
    });
    const agentId = String(props.pageParams["context-agent"] ?? props.resource?.id ?? props.pageParams.agentId ?? "");
    const scope = JSON.stringify([props.projectId, props.queryScope, agentId]);
    return (
      <ChakraProvider value={psTheme}>
        <Screen
          key={scope}
          client={client}
          readProjectHarness={readProjectHarness}
          agentId={agentId}
          section={typeof props.pageParams["settings-tab"] === "string" ? props.pageParams["settings-tab"] : undefined}
          pageParams={props.pageParams}
          locale={props.locale}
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
