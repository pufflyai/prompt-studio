import "@pstdio/ui/style.css";
import { createWebviewClient, defineExtensionView, type PropsStore, type WebviewClient } from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery, useWebviewScope, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { commands } from "./commands";
import { QuotaSurface } from "./quota-surface";
import { quotasChanged } from "./shared";
import { QuotaTranslations, useT } from "./translations";
import { useAutoRefresh } from "./use-auto-refresh";
import { type StatusProps, useActiveSession, useQuotaStatus } from "./use-quota-status";

interface QuotaViewProps {
  client: WebviewClient<typeof commands>;
  mount: HTMLElement;
  propsStore: PropsStore<StatusProps>;
}

const QuotaView = (props: QuotaViewProps) => {
  const scope = useWebviewScope(props.client.queries);
  return <ScopedQuotaView key={scope} {...props} />;
};

const ScopedQuotaView = ({ client, propsStore, mount }: QuotaViewProps) => {
  const t = useT();
  const visible = useWebviewVisibility();
  const [dashboard, setDashboard] = useState(false);
  useLayoutEffect(() => {
    if (!visible) setDashboard(false);
    if (!visible || !dashboard) return;
    const previous = mount.style.minWidth;
    mount.style.minWidth = psTheme.token("sizes.4xl");
    return () => {
      mount.style.minWidth = previous;
    };
  }, [mount, dashboard, visible]);
  const sessionId = useActiveSession(propsStore);
  const status = useQuotaStatus(client, sessionId, visible, true);
  const source = client.commands.quotas.query({}, { events: [quotasChanged] });
  const snapshot = source.getSnapshot();
  const warming = snapshot.data === undefined && snapshot.error === undefined;
  const query = useWebviewCommandQuery(source, visible || warming);
  useAutoRefresh(source, visible);
  const [dismissedError, setDismissedError] = useState<Error>();
  const readError = query.error ?? status.error;
  const showError = readError && readError !== dismissedError;

  return (
    <QuotaSurface
      key={visible ? "open" : "closed"}
      dashboard={dashboard}
      onDashboardChange={setDashboard}
      current={status.status?.selected}
      now={Date.now()}
      unavailable={!!query.error && !query.fetching}
      providers={query.data}
      error={showError ? t("details.readError", "Could not read quotas. Retrying automatically.") : undefined}
      onDismissError={() => setDismissedError(readError)}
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
          <QuotaView mount={context.mount} client={client} propsStore={context.propsStore} />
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
