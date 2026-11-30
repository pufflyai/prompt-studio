import "@pstdio/ui/style.css";
import { createWebviewClient, defineExtensionView, type WebviewClient } from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery, useWebviewScope, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import type { commands } from "./commands";
import { QuotaSurface } from "./quota-surface";
import { quotasChanged } from "./shared";
import { QuotaTranslations, useT } from "./translations";
import { useAutoRefresh } from "./use-auto-refresh";

const QuotaView = ({ client }: { client: WebviewClient<typeof commands> }) => {
  const t = useT();
  const visible = useWebviewVisibility();
  useWebviewScope(client.queries);
  const query = useWebviewCommandQuery(client.commands.quotas.query({}, { events: [quotasChanged] }), visible);
  useAutoRefresh(query.refresh, visible);
  const [refreshing, setRefreshing] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [dismissedError, setDismissedError] = useState<unknown>();
  const showError = actionError || Boolean(query.error && query.error !== dismissedError);

  return (
    <QuotaSurface
      now={Date.now()}
      providers={query.data}
      refreshing={refreshing}
      error={showError ? t("details.readError", "Could not read quotas. Refresh to try again.") : undefined}
      onDismissError={() => {
        setActionError(false);
        setDismissedError(query.error);
      }}
      onRefresh={async () => {
        setRefreshing(true);
        setActionError(false);
        setDismissedError(query.error);
        try {
          await client.commands.quotas({ refresh: true });
          query.refresh();
        } catch {
          setActionError(true);
        } finally {
          setRefreshing(false);
        }
      }}
    />
  );
};

export default defineExtensionView({
  render(context) {
    const client = createWebviewClient<typeof commands>(context.host);
    const root = createRoot(context.mount);
    const pageStyle = context.mount.ownerDocument.documentElement.style;
    const overflow = pageStyle.overflow;
    pageStyle.overflow = "hidden";
    root.render(
      <ChakraProvider value={psTheme}>
        <QuotaTranslations value={context.t}>
          <QuotaView client={client} />
        </QuotaTranslations>
      </ChakraProvider>,
    );
    return () => {
      root.unmount();
      client.queries.dispose();
      pageStyle.overflow = overflow;
    };
  },
});
