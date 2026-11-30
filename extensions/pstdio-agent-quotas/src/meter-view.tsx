import "@pstdio/ui/style.css";
import { Button, Text } from "@chakra-ui/react";
import {
  createWebviewClient,
  defineExtensionView,
  type PropsStore,
  type WebviewClient,
  type WebviewHostProps,
} from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery, useWebviewScope, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { Hourglass } from "lucide-react";
import { Component, type ContextType, type ReactNode, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import type { commands } from "./commands";
import { MeterReadout } from "./meter-readout";
import { type QuotaStatus, quotasChanged } from "./shared";
import { QuotaTranslations } from "./translations";
import { useAutoRefresh } from "./use-auto-refresh";

// Older supported hosts omit this optional prop.
type StatusProps = WebviewHostProps & {
  statusBarContext?: { activeView?: { resource?: { type: string; id: string; extensionId?: string } } };
};

const activeSession = (props: StatusProps) => {
  const resource = props.statusBarContext?.activeView?.resource;
  return resource?.type === "session" && resource.extensionId === "pstdio" ? resource.id : undefined;
};

const Meter = ({
  client,
  propsStore,
}: {
  client: WebviewClient<typeof commands>;
  propsStore: PropsStore<StatusProps>;
}) => {
  const sessionId = useSyncExternalStore(
    propsStore.subscribe,
    () => activeSession(propsStore.get()),
    () => undefined,
  );
  const scope = useWebviewScope(client.queries);
  return <SessionMeter key={scope} client={client} sessionId={sessionId} />;
};

const SessionMeter = ({ client, sessionId }: { client: WebviewClient<typeof commands>; sessionId?: string }) => {
  const visible = useWebviewVisibility();
  const query = useWebviewCommandQuery(
    client.commands.status.query({ sessionId }, { events: [quotasChanged] }),
    visible,
  );
  useAutoRefresh(query.refresh, visible);
  const [settled, setSettled] = useState<QuotaStatus>();
  const nextSettled = query.data ?? (query.error ? undefined : settled);
  if (nextSettled !== settled) setSettled(nextSettled);
  const pending = !query.data && !query.error;
  const provider = pending ? settled?.selected : query.data?.selected;

  // Keep the previous reading through a pending request. A settled empty result clears it.
  return <MeterReadout provider={provider} pending={pending} />;
};

// A status webview that renders nothing has no width and is never laid out again,
// so a failure shows a marker instead of silently disappearing.
class MeterBoundary extends Component<{ children: ReactNode }, { error?: unknown }> {
  static contextType = QuotaTranslations;
  declare context: ContextType<typeof QuotaTranslations>;
  state: { error?: unknown } = {};
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  render() {
    if (this.state.error === undefined) return this.props.children;
    console.error("[agent-quotas]", this.state.error);
    const t = this.context;
    return (
      <Button
        variant="ghost"
        size="2xs"
        tabIndex={-1}
        h="100dvh"
        gap="xs"
        color="fg.warning"
        aria-label={t("meter.failedLabel", "Agent quotas failed to load")}
      >
        <Hourglass size={14} />
        <Text textStyle="mono/XS">{t("meter.failed", "Quotas !")}</Text>
      </Button>
    );
  }
}

export default defineExtensionView<StatusProps>({
  render(context) {
    const client = createWebviewClient<typeof commands>(context.host);
    const root = createRoot(context.mount);
    root.render(
      <ChakraProvider value={psTheme}>
        <QuotaTranslations value={context.t}>
          <MeterBoundary>
            <Meter client={client} propsStore={context.propsStore} />
          </MeterBoundary>
        </QuotaTranslations>
      </ChakraProvider>,
    );
    return () => {
      root.unmount();
      client.queries.dispose();
    };
  },
});
