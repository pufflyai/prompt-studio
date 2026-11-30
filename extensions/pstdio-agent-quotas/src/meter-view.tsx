import "@pstdio/ui/style.css";
import { Button, Text } from "@chakra-ui/react";
import { createWebviewClient, defineExtensionView, type PropsStore, type WebviewClient } from "@pstdio/sdk/extensions";
import { useWebviewScope, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { Hourglass } from "lucide-react";
import { Component, type ContextType, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { commands } from "./commands";
import { MeterReadout } from "./meter-readout";
import { QuotaTranslations } from "./translations";
import { useAutoRefresh } from "./use-auto-refresh";
import { type StatusProps, useActiveSession, useQuotaStatus } from "./use-quota-status";

const Meter = ({
  client,
  propsStore,
}: {
  client: WebviewClient<typeof commands>;
  propsStore: PropsStore<StatusProps>;
}) => {
  const sessionId = useActiveSession(propsStore);
  const scope = useWebviewScope(client.queries);
  return <SessionMeter key={scope} client={client} sessionId={sessionId} />;
};

const SessionMeter = ({ client, sessionId }: { client: WebviewClient<typeof commands>; sessionId?: string }) => {
  const visible = useWebviewVisibility();
  const query = useQuotaStatus(client, sessionId, visible);
  useAutoRefresh(query.refresh, visible);
  return <MeterReadout provider={query.status?.selected} pending={query.pending} />;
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
