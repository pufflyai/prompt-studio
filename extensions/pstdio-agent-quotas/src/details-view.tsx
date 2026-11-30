import "@pstdio/ui/style.css";
import { createWebviewClient, defineExtensionView, type PropsStore, type WebviewClient } from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery, useWebviewScope, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { commands } from "./commands";
import { QuotaSurface } from "./quota-surface";
import { quotasChanged } from "./shared";
import { QuotaTranslations, useT } from "./translations";
import { useAutoRefresh } from "./use-auto-refresh";
import { type StatusProps, useActiveSession, useQuotaStatus } from "./use-quota-status";

interface QuotaViewProps {
  client: WebviewClient<typeof commands>;
  propsStore: PropsStore<StatusProps>;
}

const QuotaView = (props: QuotaViewProps) => {
  const scope = useWebviewScope(props.client.queries);
  return <ScopedQuotaView key={scope} {...props} />;
};

const ScopedQuotaView = ({ client, propsStore }: QuotaViewProps) => {
  const t = useT();
  const visible = useWebviewVisibility();
  const sessionId = useActiveSession(propsStore);
  const status = useQuotaStatus(client, sessionId, visible);
  const query = useWebviewCommandQuery(client.commands.quotas.query({}, { events: [quotasChanged] }), visible);
  useAutoRefresh(query.refresh, visible);
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [dismissedError, setDismissedError] = useState<unknown>();
  const readError = query.error ?? status.error;
  const showError = actionError || Boolean(readError && readError !== dismissedError);

  return (
    <QuotaSurface
      key={visible ? "open" : "closed"}
      current={status.status?.selected}
      canShowAll={(query.data?.length ?? status.status?.options.length ?? 0) > 1}
      pending={status.pending}
      now={Date.now()}
      providers={query.data}
      refreshing={refreshing}
      error={showError ? t("details.readError", "Could not read quotas. Refresh to try again.") : undefined}
      onDismissError={() => {
        setActionError(false);
        setDismissedError(readError);
      }}
      onRefresh={async () => {
        setRefreshing(true);
        setActionError(false);
        setDismissedError(readError);
        try {
          await client.commands.quotas({ refresh: true });
          query.refresh();
          status.refresh();
        } catch {
          setActionError(true);
        } finally {
          setRefreshing(false);
        }
      }}
    />
  );
};

export default defineExtensionView<StatusProps>({
  render(context) {
    const client = createWebviewClient<typeof commands>(context.host);
    const root = createRoot(context.mount);
    // The measured content can exceed the frame. Clip the document so only the inner ScrollArea scrolls.
    const { documentElement, body } = context.mount.ownerDocument;
    const oldRootOverflow = documentElement.style.overflow;
    const oldBodyOverflow = body.style.overflow;
    const oldBodyOverflowPriority = body.style.getPropertyPriority("overflow");
    documentElement.style.overflow = "clip";
    // Match the priority of the webview runtime’s default body overflow rules.
    body.style.setProperty("overflow", "clip", "important");
    root.render(
      <ChakraProvider value={psTheme}>
        <QuotaTranslations value={context.t}>
          <QuotaView client={client} propsStore={context.propsStore} />
        </QuotaTranslations>
      </ChakraProvider>,
    );
    return () => {
      root.unmount();
      client.queries.dispose();
      documentElement.style.overflow = oldRootOverflow;
      body.style.setProperty("overflow", oldBodyOverflow, oldBodyOverflowPriority);
    };
  },
});
